"""Unit tests for deterministic CMake vs incremental make detector."""

from __future__ import annotations

from app.core.cmake_detector import detect_cmake_requirement


def test_cold_build_always_runs_cmake():
    patch = """diff --git a/src/network/session_manager.cpp b/src/network/session_manager.cpp
--- a/src/network/session_manager.cpp
+++ b/src/network/session_manager.cpp
@@ -1,3 +1,4 @@
+// fix
"""
    decision = detect_cmake_requirement(patch, is_cold_build=True)
    assert decision.need_cmake is True
    assert decision.estimated_minutes == 30


def test_cpp_header_modification_only_skips_cmake():
    patch = """diff --git a/src/network/session_manager.h b/src/network/session_manager.h
--- a/src/network/session_manager.h
+++ b/src/network/session_manager.h
@@ -10,1 +10,2 @@
+  size_t activeCount() const;
diff --git a/src/network/session_manager.cpp b/src/network/session_manager.cpp
--- a/src/network/session_manager.cpp
+++ b/src/network/session_manager.cpp
@@ -20,1 +20,2 @@
+  return sessions_.size();
"""
    decision = detect_cmake_requirement(patch, is_cold_build=False)
    assert decision.need_cmake is False
    assert decision.estimated_minutes == 5
    assert [f.path for f in decision.changed_files] == [
        "src/network/session_manager.h",
        "src/network/session_manager.cpp",
    ]


def test_cmakelists_modification_triggers_cmake():
    patch = """diff --git a/src/CMakeLists.txt b/src/CMakeLists.txt
--- a/src/CMakeLists.txt
+++ b/src/CMakeLists.txt
@@ -1,2 +1,3 @@
+add_definitions(-DENABLE_GUARD)
"""
    decision = detect_cmake_requirement(patch, is_cold_build=False)
    assert decision.need_cmake is True
    assert decision.estimated_minutes == 10


def test_added_or_deleted_or_renamed_file_triggers_cmake():
    for mode_line in (
        "new file mode 100644",
        "deleted file mode 100644",
        "rename from src/a.cpp\nrename to src/b.cpp",
    ):
        patch = f"""diff --git a/src/a.cpp b/src/b.cpp
{mode_line}
--- a/src/a.cpp
+++ b/src/b.cpp
@@ -1,1 +1,1 @@
-int x = 1;
+int x = 2;
"""
        decision = detect_cmake_requirement(patch, is_cold_build=False)
        assert decision.need_cmake is True
