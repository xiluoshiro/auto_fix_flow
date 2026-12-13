"""Unit tests for hard-guardrail dual-patch validator (gate_validator.py)."""

from __future__ import annotations

from app.core.gate_validator import (
    validate_fix_patch,
    validate_override_patch,
    validate_repro_patch,
)


def test_repro_patch_accepts_test_files_only():
    patch = """diff --git a/tests/test_session_evict.cpp b/tests/test_session_evict.cpp
new file mode 100644
--- /dev/null
+++ b/tests/test_session_evict.cpp
@@ -0,0 +1,4 @@
+TEST(SessionTest, EvictExpired) {
+  ASSERT_EQ(mgr.evictExpired(100), 1);
+}
"""
    res = validate_repro_patch(patch)
    assert res.valid is True
    assert res.errors == []


def test_repro_patch_blocks_business_source():
    patch = """diff --git a/src/network/session_manager.cpp b/src/network/session_manager.cpp
--- a/src/network/session_manager.cpp
+++ b/src/network/session_manager.cpp
@@ -10,1 +10,2 @@
+  // tampered business code
"""
    res = validate_repro_patch(patch)
    assert res.valid is False
    assert any("repro.patch" in err for err in res.errors)


def test_fix_patch_blocks_all_test_patterns():
    test_paths = [
        "tests/network/session_test.cpp",
        "test/unit_evict.cpp",
        "cases/distributed/ha_check.cpp",
        "src/test/helper.cpp",
        "src/network/__tests__/evict.spec.ts",
        "src/network/session_test.cpp",
        "src/network/test_session.py",
    ]
    for path in test_paths:
        patch = f"""diff --git a/{path} b/{path}
--- a/{path}
+++ b/{path}
@@ -1,2 +1,2 @@
-EXPECT_EQ(a, 1);
+EXPECT_EQ(a, 0);
"""
        res = validate_fix_patch(patch)
        assert res.valid is False, f"Expected fix.patch to block {path}"
        assert any("fix.patch" in err for err in res.errors)


def test_fix_patch_blocks_path_traversal_and_malformed_patches():
    traversal = """diff --git a/../etc/passwd b/../etc/passwd
--- a/../etc/passwd
+++ b/../etc/passwd
@@ -1,1 +1,1 @@
-a
+b
"""
    assert validate_fix_patch(traversal).valid is False
    assert validate_fix_patch("").valid is False
    assert validate_fix_patch("not a diff").valid is False


def test_override_patch_validates_and_computes_cmake_decision():
    valid_cpp_patch = """diff --git a/src/network/session_manager.cpp b/src/network/session_manager.cpp
--- a/src/network/session_manager.cpp
+++ b/src/network/session_manager.cpp
@@ -112,2 +112,3 @@
+  if (!it->second) continue;
"""
    ok_res = validate_override_patch(valid_cpp_patch)
    assert ok_res.valid is True
    assert ok_res.cmake_decision is not None
    assert ok_res.cmake_decision.need_cmake is False

    bad_test_patch = """diff --git a/tests/session_test.cpp b/tests/session_test.cpp
--- a/tests/session_test.cpp
+++ b/tests/session_test.cpp
@@ -1,2 +1,2 @@
-ASSERT_TRUE(false);
+ASSERT_TRUE(true);
"""
    bad_res = validate_override_patch(bad_test_patch)
    assert bad_res.valid is False
