"""Deterministic CMake vs incremental make detector (stdlib-only, mirrors frontend cmakeDetector.ts)."""

from __future__ import annotations

import re

from ..schemas import ChangedFileEntry, CMakeDecision

SOURCE_ONLY_EXT_RE = re.compile(r"\.(cpp|cc|cxx|c|h|hpp|hh|hxx|inl)$", re.IGNORECASE)
CMAKE_TRIGGER_FILE_RE = re.compile(r"(^|/)(CMakeLists\.txt|[^/]+\.cmake|[^/]+\.in)$", re.IGNORECASE)
DIFF_GIT_RE = re.compile(r"^diff --git a/(.+?) b/(.+)$")
PLUS_FILE_RE = re.compile(r"^\+\+\+ b/(.+)$")


def parse_changed_files_from_patch(patch_text: str) -> list[ChangedFileEntry]:
    """Extract changed file paths and git statuses (M/A/D/R) from a unified diff."""
    lines = patch_text.splitlines()
    entries: list[ChangedFileEntry] = []
    seen_paths: set[str] = set()
    current: ChangedFileEntry | None = None

    def flush() -> None:
        nonlocal current
        if current is not None and current.path not in seen_paths:
            seen_paths.add(current.path)
            entries.append(current)
        current = None

    for line in lines:
        diff_match = DIFF_GIT_RE.match(line)
        if diff_match:
            flush()
            current = ChangedFileEntry(status="M", path=diff_match.group(2))
            continue

        if current is None:
            plus_match = PLUS_FILE_RE.match(line)
            if plus_match and plus_match.group(1) != "/dev/null":
                path = plus_match.group(1)
                if path not in seen_paths:
                    seen_paths.add(path)
                    entries.append(ChangedFileEntry(status="M", path=path))
            continue

        if line.startswith("new file mode"):
            current = ChangedFileEntry(status="A", path=current.path)
        elif line.startswith("deleted file mode"):
            current = ChangedFileEntry(status="D", path=current.path)
        elif line.startswith("rename from") or line.startswith("rename to"):
            current = ChangedFileEntry(status="R", path=current.path)

    flush()
    return entries


def detect_cmake_requirement(patch_text: str, is_cold_build: bool = False) -> CMakeDecision:
    """Determine deterministically whether full CMake reconfigure or incremental make is required."""
    changed_files = parse_changed_files_from_patch(patch_text)

    if is_cold_build:
        return CMakeDecision(
            need_cmake=True,
            reason="首次拉取分支并建立编译目录（无 CMakeCache.txt），需执行完整 cmake + make -j4",
            estimated_minutes=30,
            changed_files=changed_files,
        )

    if not changed_files:
        return CMakeDecision(
            need_cmake=False,
            reason="未解析到新增或构建配置文件变更，默认采用增量 make 快速验证",
            estimated_minutes=5,
            changed_files=changed_files,
        )

    structural_changes = [
        entry
        for entry in changed_files
        if entry.status in {"A", "D", "R"} or CMAKE_TRIGGER_FILE_RE.search(entry.path)
    ]

    if structural_changes:
        names = ", ".join(f"{entry.status} {entry.path}" for entry in structural_changes)
        return CMakeDecision(
            need_cmake=True,
            reason=f"检测到构建脚本或文件增删重命名 ({names})，将重新运行 cmake 并结合 ccache 增量编译",
            estimated_minutes=10,
            changed_files=changed_files,
        )

    all_source_only = all(
        entry.status == "M" and SOURCE_ONLY_EXT_RE.search(entry.path)
        for entry in changed_files
    )

    if all_source_only:
        return CMakeDecision(
            need_cmake=False,
            reason="仅修改既有 C/C++ 源码与头文件 (.cpp/.h)，跳过 cmake，直接执行增量 make",
            estimated_minutes=5,
            changed_files=changed_files,
        )

    return CMakeDecision(
        need_cmake=True,
        reason="存在非纯 C/C++ 源码文件改动，为保证构建产物一致将重新执行 cmake",
        estimated_minutes=10,
        changed_files=changed_files,
    )
