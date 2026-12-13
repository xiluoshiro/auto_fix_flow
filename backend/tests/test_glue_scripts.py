"""Tests for Python 3.7.9+ compatibility and behavior of intranet glue scripts."""

from __future__ import annotations

import ast
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
CMAKE_GLUE = REPO_ROOT / "scripts" / "intranet_glue" / "cmake_build.py"
GDB_GLUE = REPO_ROOT / "scripts" / "intranet_glue" / "gdb_snapshot.sh"


def test_cmake_build_parses_under_python_37_syntax():
    src = CMAKE_GLUE.read_text(encoding="utf-8")
    ast.parse(src, filename=str(CMAKE_GLUE), feature_version=(3, 7))


def test_gdb_snapshot_sh_uses_lf_line_endings():
    raw = GDB_GLUE.read_bytes()
    assert b"\r\n" not in raw
    assert raw.startswith(b"#!/usr/bin/env bash\n")


def test_cmake_build_dry_run_decisions(tmp_path: Path):
    ws = tmp_path / "src"
    ws.mkdir()
    build_dir = tmp_path / "build"
    build_dir.mkdir()

    cpp_patch = tmp_path / "cpp_only.patch"
    cpp_patch.write_text(
        "diff --git a/src/a.cpp b/src/a.cpp\n"
        "--- a/src/a.cpp\n"
        "+++ b/src/a.cpp\n"
        "@@ -1,1 +1,1 @@\n-a\n+b\n",
        encoding="utf-8",
    )

    # 1) No CMakeCache.txt -> cold build runs cmake
    cold = subprocess.run(
        [
            sys.executable,
            str(CMAKE_GLUE),
            "--workspace",
            str(ws),
            "--build-dir",
            str(build_dir),
            "--patch",
            str(cpp_patch),
            "--dry-run",
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    assert "need_cmake=True" in cold.stdout

    # 2) With CMakeCache.txt and cpp-only patch -> skips cmake
    (build_dir / "CMakeCache.txt").write_text("# cached\n", encoding="utf-8")
    inc = subprocess.run(
        [
            sys.executable,
            str(CMAKE_GLUE),
            "--workspace",
            str(ws),
            "--build-dir",
            str(build_dir),
            "--patch",
            str(cpp_patch),
            "--dry-run",
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    assert "need_cmake=False" in inc.stdout

    # 3) With CMakeLists.txt patch -> reruns cmake
    cmake_patch = tmp_path / "cmake_change.patch"
    cmake_patch.write_text(
        "diff --git a/CMakeLists.txt b/CMakeLists.txt\n"
        "--- a/CMakeLists.txt\n"
        "+++ b/CMakeLists.txt\n"
        "@@ -1,1 +1,2 @@\n+set(FOO 1)\n",
        encoding="utf-8",
    )
    reconf = subprocess.run(
        [
            sys.executable,
            str(CMAKE_GLUE),
            "--workspace",
            str(ws),
            "--build-dir",
            str(build_dir),
            "--patch",
            str(cmake_patch),
            "--dry-run",
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    assert "need_cmake=True" in reconf.stdout
