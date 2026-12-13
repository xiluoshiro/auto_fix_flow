"""Unit tests for OpenCodeCodingAgentAdapter (CLI resolution, NDJSON parsing, git diff, env isolation)."""

from __future__ import annotations

import os
import subprocess
from pathlib import Path

from app.adapters.interfaces import UserContext
from app.adapters.opencode import (
    OpenCodeCodingAgentAdapter,
    build_sanitized_env,
    extract_unified_patch,
    parse_opencode_ndjson,
    resolve_opencode_binary,
)
from app.config import Settings
from app.core.gate_validator import validate_fix_patch


def test_resolve_opencode_binary_prefers_explicit_config():
    assert resolve_opencode_binary("/custom/bin/opencode") == "/custom/bin/opencode"


def test_build_command_includes_headless_json_auto_dir_and_model():
    adapter = OpenCodeCodingAgentAdapter(
        Settings(
            coding_agent_mode="opencode",
            opencode_bin="opencode-custom",
            opencode_model="deepseek/deepseek-v4-flash",
            opencode_auto_approve=True,
        )
    )
    cmd = adapter.build_command(workspace_dir="/tmp/repo", prompt="fix null ptr")
    assert cmd[:5] == ["opencode-custom", "run", "--format", "json", "--dir"]
    assert "/tmp/repo" in cmd
    assert "--auto" in cmd
    assert "-m" in cmd
    assert "deepseek/deepseek-v4-flash" in cmd
    assert cmd[-1] == "fix null ptr"


def test_parse_opencode_ndjson_handles_tool_text_and_error_events():
    sample = "\n".join(
        [
            '{"type":"step_start","part":{"type":"step-start"}}',
            '{"type":"tool_use","part":{"type":"tool","tool":"edit","state":{"status":"completed","title":"src/a.cpp"}}}',
            '{"type":"text","part":{"type":"text","text":"Fixed null pointer in evictExpired."}}',
            '{"type":"error","error":"minor warning"}',
            "plain stdout line",
        ]
    )
    logs, assistant_text = parse_opencode_ndjson(sample)
    assert any("[opencode:tool] edit (completed)" in item.text for item in logs)
    assert any("Fixed null pointer" in item.text for item in logs)
    assert any(item.level == "ERROR" for item in logs)
    assert "Fixed null pointer in evictExpired." in assistant_text


def test_build_sanitized_env_strips_control_plane_secrets_and_adds_user_context(monkeypatch):
    monkeypatch.setenv("INTERNAL_GIT_PAT", "super-secret-pat")
    monkeypatch.setenv("FASTGPT_KEY_INTAKE", "fastgpt-secret")
    monkeypatch.setenv("RUNNER_TOKEN", "runner-secret")

    env = build_sanitized_env(UserContext(employee_no="E1024", user_name="张工"))
    assert "INTERNAL_GIT_PAT" not in env
    assert "FASTGPT_KEY_INTAKE" not in env
    assert "RUNNER_TOKEN" not in env
    assert env["AUTOFIX_USER_EMP_NO"] == "E1024"
    assert env["AUTOFIX_USER_NAME"] == "张工"


def test_extract_unified_patch_from_git_repo_passes_gate_validator(tmp_path: Path):
    src_dir = tmp_path / "src"
    src_dir.mkdir()
    target = src_dir / "session_check.cpp"
    target.write_text("int check(int* p) {\n  return *p;\n}\n", encoding="utf-8")

    subprocess.run(["git", "init"], cwd=tmp_path, check=True, capture_output=True)
    subprocess.run(["git", "config", "user.email", "test@local"], cwd=tmp_path, check=True)
    subprocess.run(["git", "config", "user.name", "Test"], cwd=tmp_path, check=True)
    subprocess.run(["git", "add", "."], cwd=tmp_path, check=True)
    subprocess.run(["git", "commit", "-m", "init"], cwd=tmp_path, check=True, capture_output=True)

    target.write_text("int check(int* p) {\n  if (!p) return -1;\n  return *p;\n}\n", encoding="utf-8")

    patch = extract_unified_patch(str(tmp_path))
    assert patch is not None
    assert "diff --git a/src/session_check.cpp b/src/session_check.cpp" in patch

    guard = validate_fix_patch(patch)
    assert guard.valid is True


def test_generate_fix_patch_with_mocked_subprocess(monkeypatch, tmp_path: Path):
    target = tmp_path / "src" / "main.cpp"
    target.parent.mkdir(parents=True)
    target.write_text("int f() { return 1; }\n", encoding="utf-8")
    subprocess.run(["git", "init"], cwd=tmp_path, check=True, capture_output=True)
    subprocess.run(["git", "config", "user.email", "test@local"], cwd=tmp_path, check=True)
    subprocess.run(["git", "config", "user.name", "Test"], cwd=tmp_path, check=True)
    subprocess.run(["git", "add", "."], cwd=tmp_path, check=True)
    subprocess.run(["git", "commit", "-m", "init"], cwd=tmp_path, check=True, capture_output=True)

    def fake_run(cmd, **kwargs):
        if os.path.basename(cmd[0]).startswith("opencode"):
            target.write_text("int f() { return 0; }\n", encoding="utf-8")
            return subprocess.CompletedProcess(
                args=cmd,
                returncode=0,
                stdout='{"type":"text","part":{"text":"Updated src/main.cpp"}}\n',
                stderr="",
            )
        return orig_run(cmd, **kwargs)

    orig_run = subprocess.run
    monkeypatch.setattr("app.adapters.opencode.subprocess.run", fake_run)

    adapter = OpenCodeCodingAgentAdapter(
        Settings(
            coding_agent_mode="opencode",
            opencode_bin="opencode",
            opencode_workspace_dir=str(tmp_path),
        )
    )
    res = adapter.generate_fix_patch(
        run_id="RUN-OC-1",
        ticket_id="BUG-1",
        description="f() should return 0",
        scenario="A_SMOOTH",
        attempt=1,
        human_feedback="focus on src/main.cpp",
    )
    assert res.patch_content is not None
    assert "src/main.cpp" in res.patch_content
    assert validate_fix_patch(res.patch_content).valid is True
