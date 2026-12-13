"""Stdlib-only CMake vs incremental make decision rules for worker nodes."""

from __future__ import annotations

import re

SOURCE_ONLY_EXT_RE = re.compile(r"\.(cpp|cc|cxx|c|h|hpp|hh|hxx|inl)$", re.IGNORECASE)
CMAKE_TRIGGER_FILE_RE = re.compile(r"(^|/)(CMakeLists\.txt|[^/]+\.cmake|[^/]+\.in)$", re.IGNORECASE)
DIFF_GIT_RE = re.compile(r"^diff --git a/(.+?) b/(.+)$")
PLUS_FILE_RE = re.compile(r"^\+\+\+ b/(.+)$")


def parse_changed_files_from_patch(patch_text: str) -> list[dict[str, str]]:
    lines = patch_text.splitlines()
    entries: list[dict[str, str]] = []
    seen_paths: set[str] = set()
    current: dict[str, str] | None = None

    def flush() -> None:
        nonlocal current
        if current is not None and current["path"] not in seen_paths:
            seen_paths.add(current["path"])
            entries.append(current)
        current = None

    for line in lines:
        diff_match = DIFF_GIT_RE.match(line)
        if diff_match:
            flush()
            current = {"status": "M", "path": diff_match.group(2)}
            continue

        if current is None:
            plus_match = PLUS_FILE_RE.match(line)
            if plus_match and plus_match.group(1) != "/dev/null":
                path = plus_match.group(1)
                if path not in seen_paths:
                    seen_paths.add(path)
                    entries.append({"status": "M", "path": path})
            continue

        if line.startswith("new file mode"):
            current = {"status": "A", "path": current["path"]}
        elif line.startswith("deleted file mode"):
            current = {"status": "D", "path": current["path"]}
        elif line.startswith("rename from") or line.startswith("rename to"):
            current = {"status": "R", "path": current["path"]}

    flush()
    return entries


def detect_cmake_requirement(patch_text: str, is_cold_build: bool = False) -> dict[str, object]:
    changed_files = parse_changed_files_from_patch(patch_text)

    if is_cold_build:
        return {
            "needCmake": True,
            "reason": "首次拉取分支并建立编译目录（无 CMakeCache.txt），需执行完整 cmake + make",
            "estimatedMinutes": 30,
            "changedFiles": changed_files,
        }

    if not changed_files:
        return {
            "needCmake": False,
            "reason": "未解析到新增或构建配置文件变更，默认采用增量 make 快速验证",
            "estimatedMinutes": 5,
            "changedFiles": changed_files,
        }

    structural = [
        entry
        for entry in changed_files
        if entry["status"] in {"A", "D", "R"} or CMAKE_TRIGGER_FILE_RE.search(entry["path"])
    ]
    if structural:
        names = ", ".join(f"{e['status']} {e['path']}" for e in structural)
        return {
            "needCmake": True,
            "reason": f"检测到构建脚本或文件增删重命名 ({names})，将重新运行 cmake 并结合 ccache 增量编译",
            "estimatedMinutes": 10,
            "changedFiles": changed_files,
        }

    if all(entry["status"] == "M" and SOURCE_ONLY_EXT_RE.search(entry["path"]) for entry in changed_files):
        return {
            "needCmake": False,
            "reason": "仅修改既有 C/C++ 源码与头文件 (.cpp/.h)，跳过 cmake，直接执行增量 make",
            "estimatedMinutes": 5,
            "changedFiles": changed_files,
        }

    return {
        "needCmake": True,
        "reason": "存在非纯 C/C++ 源码文件改动，为保证构建产物一致将重新执行 cmake",
        "estimatedMinutes": 10,
        "changedFiles": changed_files,
    }
