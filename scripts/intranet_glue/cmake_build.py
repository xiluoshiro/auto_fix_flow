#!/usr/bin/env python3
"""
Python 3.7.9+ stdlib-only deterministic CMake vs incremental make runner.
Designed to run inside legacy intranet C/C++ build containers or CentOS 7 hosts.
"""

from __future__ import print_function

import argparse
import os
import re
import subprocess
import sys
from typing import Dict, List, Optional, Tuple

SOURCE_ONLY_EXT_RE = re.compile(r"\.(cpp|cc|cxx|c|h|hpp|hh|hxx|inl)$", re.IGNORECASE)
CMAKE_TRIGGER_FILE_RE = re.compile(r"(^|/)(CMakeLists\.txt|[^/]+\.cmake|[^/]+\.in)$", re.IGNORECASE)
DIFF_GIT_RE = re.compile(r"^diff --git a/(.+?) b/(.+)$")
PLUS_FILE_RE = re.compile(r"^\+\+\+ b/(.+)$")
CMAKE_STALE_RE = re.compile(
    r"(CMakeCache\.txt|re-run cmake|CMAKE_COMMAND|No rule to make target)",
    re.IGNORECASE,
)


def parse_changed_files_from_patch(patch_text):
    # type: (str) -> List[Tuple[str, str]]
    entries = []  # type: List[Tuple[str, str]]
    seen = set()
    current_status = None  # type: Optional[str]
    current_path = None  # type: Optional[str]

    def flush():
        # type: () -> None
        nonlocal current_status, current_path
        if current_path is not None and current_path not in seen:
            seen.add(current_path)
            entries.append((current_status or "M", current_path))
        current_status = None
        current_path = None

    for line in patch_text.splitlines():
        m = DIFF_GIT_RE.match(line)
        if m:
            flush()
            current_status = "M"
            current_path = m.group(2)
            continue
        if current_path is None:
            pm = PLUS_FILE_RE.match(line)
            if pm and pm.group(1) != "/dev/null":
                path = pm.group(1)
                if path not in seen:
                    seen.add(path)
                    entries.append(("M", path))
            continue
        if line.startswith("new file mode"):
            current_status = "A"
        elif line.startswith("deleted file mode"):
            current_status = "D"
        elif line.startswith("rename from") or line.startswith("rename to"):
            current_status = "R"

    flush()
    return entries


def parse_changed_files_from_git(workspace_dir):
    # type: (str) -> List[Tuple[str, str]]
    proc = subprocess.run(
        ["git", "-C", workspace_dir, "diff", "--name-status"],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        universal_newlines=True,
    )
    if proc.returncode != 0:
        return []
    entries = []  # type: List[Tuple[str, str]]
    for line in proc.stdout.splitlines():
        parts = line.strip().split("\t")
        if len(parts) >= 2:
            status = parts[0][:1]
            path = parts[-1]
            entries.append((status, path))
    return entries


def decide_cmake_needed(build_dir, changed_files):
    # type: (str, List[Tuple[str, str]]) -> Tuple[bool, str]
    cache_path = os.path.join(build_dir, "CMakeCache.txt")
    if not os.path.exists(cache_path):
        return True, "CMakeCache.txt missing (cold build)"

    if not changed_files:
        return False, "no structural changes detected; incremental make"

    for status, path in changed_files:
        if status in ("A", "D", "R") or CMAKE_TRIGGER_FILE_RE.search(path):
            return True, "structural/build file changed ({0} {1})".format(status, path)

    if all(status == "M" and SOURCE_ONLY_EXT_RE.search(path) for status, path in changed_files):
        return False, "only existing C/C++ sources/headers modified; skip cmake"

    return True, "non-C/C++ source modification; rerun cmake for safety"


def run_cmd(cmd, cwd=None, dry_run=False):
    # type: (List[str], Optional[str], bool) -> Tuple[int, str]
    print("[cmake_build] EXEC:", " ".join(cmd))
    if dry_run:
        return 0, ""
    proc = subprocess.run(
        cmd,
        cwd=cwd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        universal_newlines=True,
    )
    if proc.stdout:
        print(proc.stdout)
    return proc.returncode, proc.stdout or ""


def main():
    # type: () -> int
    parser = argparse.ArgumentParser(description="Deterministic CMake vs incremental make runner")
    parser.add_argument("--workspace", required=True, help="C/C++ source directory")
    parser.add_argument("--build-dir", required=True, help="CMake build directory")
    parser.add_argument("--make-jobs", type=int, default=4, help="Parallel make -j cap")
    parser.add_argument("--patch", default="", help="Optional path to unified diff patch file")
    parser.add_argument("--cmake-args", default="", help="Extra CMake arguments")
    parser.add_argument("--dry-run", action="store_true", help="Print decision without compiling")
    args = parser.parse_args()

    if args.patch and os.path.isfile(args.patch):
        with open(args.patch, "r", encoding="utf-8", errors="replace") as fh:
            changed = parse_changed_files_from_patch(fh.read())
    else:
        changed = parse_changed_files_from_git(args.workspace)

    need_cmake, reason = decide_cmake_needed(args.build_dir, changed)
    print("[cmake_build] DECISION: need_cmake={0} ({1})".format(need_cmake, reason))

    if not os.path.isdir(args.build_dir) and not args.dry_run:
        os.makedirs(args.build_dir)

    cmake_cmd = ["cmake", "-S", args.workspace, "-B", args.build_dir]
    if args.cmake_args.strip():
        cmake_cmd.extend(args.cmake_args.strip().split())
    make_cmd = ["make", "-C", args.build_dir, "-j{0}".format(max(1, args.make_jobs))]

    if need_cmake:
        rc, _ = run_cmd(cmake_cmd, dry_run=args.dry_run)
        if rc != 0:
            return rc

    rc, out = run_cmd(make_cmd, dry_run=args.dry_run)
    if rc != 0 and not need_cmake and CMAKE_STALE_RE.search(out):
        print("[cmake_build] Incremental make reported stale CMake state; falling back to cmake && make")
        rc_cmake, _ = run_cmd(cmake_cmd, dry_run=args.dry_run)
        if rc_cmake != 0:
            return rc_cmake
        rc, _ = run_cmd(make_cmd, dry_run=args.dry_run)
    return rc


if __name__ == "__main__":
    sys.exit(main())
