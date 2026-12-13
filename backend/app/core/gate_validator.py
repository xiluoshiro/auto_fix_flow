"""Hard-guardrail dual-patch validator preventing test-tampering and path traversal."""

from __future__ import annotations

import fnmatch
import posixpath
import re
from dataclasses import dataclass, field

from ..schemas import ChangedFileEntry, CMakeDecision
from .cmake_detector import detect_cmake_requirement, parse_changed_files_from_patch

DEFAULT_TEST_PATH_PATTERNS: tuple[str, ...] = (
    "tests/**",
    "test/**",
    "cases/**",
    "src/test/**",
    "**/__tests__/**",
    "**/*_test.*",
    "**/*.spec.*",
    "**/test_*.*",
)

HUNK_HEADER_RE = re.compile(r"^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@", re.MULTILINE)


@dataclass(frozen=True)
class GateValidationResult:
    valid: bool
    errors: list[str] = field(default_factory=list)
    changed_files: list[ChangedFileEntry] = field(default_factory=list)
    cmake_decision: CMakeDecision | None = None


def _normalize_repo_path(path: str) -> str:
    return path.replace("\\", "/").strip()


def _is_unsafe_path(path: str) -> bool:
    norm = _normalize_repo_path(path)
    if not norm or norm.startswith("/") or re.match(r"^[A-Za-z]:", norm):
        return True
    parts = [p for p in norm.split("/") if p]
    if ".." in parts:
        return True
    collapsed = posixpath.normpath(norm)
    return collapsed.startswith("..") or collapsed.startswith("/")


def is_test_path(path: str, test_patterns: tuple[str, ...] | list[str] = DEFAULT_TEST_PATH_PATTERNS) -> bool:
    """Check whether a repository-relative path belongs to test directories or test files."""
    norm = _normalize_repo_path(path).lstrip("./")
    basename = posixpath.basename(norm)
    for pattern in test_patterns:
        pat = _normalize_repo_path(pattern)
        if pat.endswith("/**"):
            prefix = pat[:-3]
            if norm == prefix or norm.startswith(prefix + "/"):
                return True
        if pat.startswith("**/"):
            sub = pat[3:]
            if fnmatch.fnmatch(norm, sub) or fnmatch.fnmatch(basename, sub) or f"/{sub}" in f"/{norm}":
                if sub.endswith("/**"):
                    dir_name = sub[:-3]
                    if f"/{dir_name}/" in f"/{norm}/":
                        return True
                elif fnmatch.fnmatch(basename, sub) or fnmatch.fnmatch(norm, pat):
                    return True
        if fnmatch.fnmatch(norm, pat):
            return True
    return False


def validate_patch_structure(patch_text: str) -> GateValidationResult:
    """Verify non-empty unified diff format, valid hunks, and safe relative paths."""
    errors: list[str] = []
    if not patch_text or not patch_text.strip():
        return GateValidationResult(valid=False, errors=["补丁内容不能为空"])

    if not HUNK_HEADER_RE.search(patch_text):
        errors.append("补丁缺少标准 unified diff hunk 标记 (@@ ... @@)")

    changed_files = parse_changed_files_from_patch(patch_text)
    if not changed_files:
        errors.append("未解析到任何有效的变更文件路径 (diff --git / +++ b/)")

    for entry in changed_files:
        if _is_unsafe_path(entry.path):
            errors.append(f"检测到非法路径或路径穿越: {entry.path}")

    return GateValidationResult(
        valid=len(errors) == 0,
        errors=errors,
        changed_files=changed_files,
    )


def validate_repro_patch(
    patch_text: str,
    test_patterns: tuple[str, ...] | list[str] = DEFAULT_TEST_PATH_PATTERNS,
) -> GateValidationResult:
    """Hard guardrail: repro.patch MUST ONLY touch test files, never business source code."""
    base = validate_patch_structure(patch_text)
    if not base.valid:
        return base

    errors = list(base.errors)
    for entry in base.changed_files:
        if not is_test_path(entry.path, test_patterns):
            errors.append(
                f"repro.patch 禁止修改业务源码 ({entry.path})，仅允许修改测试目录或测试文件"
            )

    return GateValidationResult(
        valid=len(errors) == 0,
        errors=errors,
        changed_files=base.changed_files,
    )


def validate_fix_patch(
    patch_text: str,
    test_patterns: tuple[str, ...] | list[str] = DEFAULT_TEST_PATH_PATTERNS,
) -> GateValidationResult:
    """Hard guardrail: fix.patch MUST NOT touch test directories or test files."""
    base = validate_patch_structure(patch_text)
    if not base.valid:
        return base

    errors = list(base.errors)
    for entry in base.changed_files:
        if is_test_path(entry.path, test_patterns):
            errors.append(
                f"fix.patch 严禁触碰测试文件 ({entry.path})，防止通过修改断言或跳过用例作弊"
            )

    return GateValidationResult(
        valid=len(errors) == 0,
        errors=errors,
        changed_files=base.changed_files,
    )


def validate_override_patch(
    patch_text: str,
    test_patterns: tuple[str, ...] | list[str] = DEFAULT_TEST_PATH_PATTERNS,
) -> GateValidationResult:
    """Validate human OVERRIDE_PATCH against fix_patch rules and attach deterministic CMakeDecision."""
    fix_res = validate_fix_patch(patch_text, test_patterns=test_patterns)
    if not fix_res.valid:
        return fix_res

    cmake_decision = detect_cmake_requirement(patch_text, is_cold_build=False)
    return GateValidationResult(
        valid=True,
        errors=[],
        changed_files=fix_res.changed_files,
        cmake_decision=cmake_decision,
    )
