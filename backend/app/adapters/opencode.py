"""Real OpenCode CLI CodingAgentAdapter with headless execution and secret isolation."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from pathlib import Path

from ..config import Settings
from ..schemas import DemoScenario
from .interfaces import CodingAgentPatchResult, LogSpec, UserContext

SECRET_ENV_KEYS: tuple[str, ...] = (
    "INTERNAL_GIT_PAT",
    "JENKINS_API_TOKEN",
    "WEBHOOK_TOKEN",
    "RUNNER_TOKEN",
    "POSTGRES_PASSWORD",
    "DATABASE_URL",
)

SECRET_ENV_PREFIXES: tuple[str, ...] = (
    "FASTGPT_KEY_",
    "IM_BOT_",
)

VOLTA_OPENCODE_REL = (
    Path("Volta")
    / "tools"
    / "image"
    / "packages"
    / "opencode-ai"
    / "node_modules"
    / "opencode-ai"
    / "bin"
    / "opencode.exe"
)


def resolve_opencode_binary(configured_bin: str = "") -> str:
    """Resolve opencode executable, bypassing Windows Volta shim when volta is absent."""
    if configured_bin and configured_bin.strip():
        return configured_bin.strip()

    found = shutil.which("opencode")
    if os.name == "nt":
        local_app = os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
        volta_exe = Path(local_app) / VOLTA_OPENCODE_REL
        if volta_exe.is_file() and (
            found is None or (found.lower().endswith((".cmd", ".bat")) and shutil.which("volta") is None)
        ):
            return str(volta_exe)

    return found or "opencode"


def parse_opencode_ndjson(stdout_text: str) -> tuple[list[LogSpec], str]:
    """Parse `opencode run --format json` NDJSON stream into LogSpecs and assistant text."""
    logs: list[LogSpec] = []
    text_chunks: list[str] = []

    for raw_line in stdout_text.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            logs.append(LogSpec("INFO", f"[opencode] {line[:400]}"))
            continue

        if not isinstance(event, dict):
            continue

        evt_type = str(event.get("type") or "").lower()
        part = event.get("part") if isinstance(event.get("part"), dict) else {}

        if evt_type == "error" or "error" in event:
            err_obj = event.get("error") or part.get("error") or event
            logs.append(LogSpec("ERROR", f"[opencode:error] {str(err_obj)[:400]}"))
            continue

        if evt_type in {"tool_use", "tool"} or part.get("type") == "tool":
            tool_name = str(part.get("tool") or event.get("tool") or "tool")
            state = part.get("state") if isinstance(part.get("state"), dict) else {}
            status = str(state.get("status") or part.get("status") or "done")
            title = str(state.get("title") or "")
            summary = f"[opencode:tool] {tool_name} ({status})" + (f" - {title[:200]}" if title else "")
            logs.append(LogSpec("INFO", summary))
            continue

        txt = part.get("text") or event.get("text") or event.get("content")
        if isinstance(txt, str) and txt.strip():
            text_chunks.append(txt)
            snippet = txt.strip().splitlines()[0][:300]
            logs.append(LogSpec("INFO", f"[opencode] {snippet}"))

    return logs, "\n".join(text_chunks)


def extract_unified_patch(workspace_dir: str, assistant_text: str = "") -> str | None:
    """Extract unified diff from git working tree first, falling back to assistant text."""
    ws = Path(workspace_dir)
    if ws.is_dir() and (ws / ".git").exists():
        proc = subprocess.run(
            ["git", "-C", str(ws), "diff", "--no-color"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            check=False,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            return proc.stdout

    match = re.search(r"(diff --git a/[\s\S]+)", assistant_text)
    if match:
        candidate = match.group(1).strip()
        if candidate.endswith("```"):
            candidate = candidate[:-3].rstrip()
        return candidate + "\n"
    return None


def build_sanitized_env(user_context: UserContext | None = None) -> dict[str, str]:
    """Build subprocess env without control-plane credentials; attach user_context metadata."""
    env = dict(os.environ)
    for key in SECRET_ENV_KEYS:
        env.pop(key, None)
    for key in list(env.keys()):
        if any(key.startswith(prefix) for prefix in SECRET_ENV_PREFIXES):
            env.pop(key, None)
    # Prevent headless hangs from interactive LSP/formatter hooks (e.g. clangd/clang-format)
    env.setdefault("OPENCODE_CONFIG_CONTENT", json.dumps({"lsp": False, "formatter": False}))
    if user_context is not None:
        env["AUTOFIX_USER_EMP_NO"] = user_context.employee_no
        env["AUTOFIX_USER_NAME"] = user_context.user_name
    return env


class OpenCodeCodingAgentAdapter:
    """Invokes local or intranet `opencode run --format json` in headless mode."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def build_prompt(
        self,
        *,
        ticket_id: str,
        description: str,
        attempt: int,
        human_feedback: str | None = None,
    ) -> str:
        parts = [
            f"Ticket: {ticket_id} (attempt {attempt})",
            f"Problem description: {description}",
            "Rules:",
            "1. Locate the root cause and fix ONLY business source files in this workspace.",
            "2. NEVER modify test files (tests/, test/, cases/, src/test/, *_test.*, *.spec.*, test_*.*).",
            "3. Keep changes minimal, clean, and ready for `git diff`.",
        ]
        if human_feedback:
            parts.insert(
                2,
                f"HIGHEST PRIORITY HUMAN STEERING CONSTRAINT: {human_feedback}",
            )
        return "\n".join(parts)

    def build_command(
        self,
        *,
        workspace_dir: str,
        prompt: str,
    ) -> list[str]:
        bin_path = resolve_opencode_binary(self.settings.opencode_bin)
        cmd = [bin_path, "run", "--format", "json", "--dir", workspace_dir]
        if self.settings.opencode_auto_approve:
            cmd.append("--auto")
        if self.settings.opencode_model:
            cmd.extend(["-m", self.settings.opencode_model])
        cmd.append(prompt)
        return cmd

    def generate_fix_patch(
        self,
        *,
        run_id: str,
        ticket_id: str,
        description: str,
        scenario: DemoScenario,
        attempt: int,
        human_feedback: str | None = None,
        force_success: bool = False,
        user_context: UserContext | None = None,
        workspace_dir_override: str | None = None,
    ) -> CodingAgentPatchResult:
        workspace_dir = (
            workspace_dir_override
            or self.settings.opencode_workspace_dir
            or os.getcwd()
        )
        prompt = self.build_prompt(
            ticket_id=ticket_id,
            description=description,
            attempt=attempt,
            human_feedback=human_feedback,
        )
        cmd = self.build_command(workspace_dir=workspace_dir, prompt=prompt)
        env = build_sanitized_env(user_context)

        try:
            proc = subprocess.run(
                cmd,
                cwd=workspace_dir,
                stdin=subprocess.DEVNULL,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                env=env,
                timeout=self.settings.opencode_timeout_sec,
                check=False,
            )
        except subprocess.TimeoutExpired as exc:
            raise RuntimeError(
                f"opencode timed out after {self.settings.opencode_timeout_sec}s"
            ) from exc

        logs, assistant_text = parse_opencode_ndjson(proc.stdout or "")
        if proc.stderr and proc.stderr.strip():
            logs.append(LogSpec("WARN", f"[opencode:stderr] {proc.stderr.strip()[:400]}"))

        if proc.returncode != 0:
            raise RuntimeError(
                f"opencode exited with code {proc.returncode}: {(proc.stderr or proc.stdout or '')[:400]}"
            )

        patch = extract_unified_patch(workspace_dir, assistant_text)
        if not patch:
            logs.append(LogSpec("WARN", "[opencode] 未检测到 git diff 改动"))
            return CodingAgentPatchResult(
                logs=logs,
                patch_content=None,
                drifted=False,
                summary="opencode 执行完成但未产出代码 diff",
            )

        logs.append(LogSpec("INFO", "[opencode] 已采集工作区 git diff 补丁，送入硬门禁校验"))
        return CodingAgentPatchResult(
            logs=logs,
            patch_content=patch,
            drifted=False,
            summary="opencode 已定位并生成修复补丁",
        )
