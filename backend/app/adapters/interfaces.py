"""Hexagonal adapter protocols and shared context dataclasses."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Protocol

from ..schemas import (
    CMakeDecision,
    DemoScenario,
    GdbSnapshot,
    JenkinsDiffCase,
    JenkinsStatusInfo,
    JudgeResult,
    MrInfo,
    StageKey,
    TargetedCheckCase,
)


@dataclass(frozen=True)
class UserContext:
    """Reserved per-user credential context for V2 multi-user git/AI execution."""

    employee_no: str
    user_name: str
    git_token: str = ""
    intranet_token: str = ""


@dataclass(frozen=True)
class LogSpec:
    level: str
    text: str


@dataclass(frozen=True)
class ReproResult:
    logs: list[LogSpec]
    gdb_snapshot: GdbSnapshot
    runner_node: str = "node-build-02"


@dataclass(frozen=True)
class BuildVerifyResult:
    logs: list[LogSpec]
    patch_content: str
    judge: JudgeResult
    exit_code: int = 0
    runner_node: str = "node-build-03"


@dataclass(frozen=True)
class TargetedCheckResult:
    logs: list[LogSpec]
    command: str
    cases: list[TargetedCheckCase]
    runner_node: str = "node-build-03"


@dataclass(frozen=True)
class CodingAgentPatchResult:
    logs: list[LogSpec]
    patch_content: str | None
    drifted: bool = False
    summary: str = ""


class SandboxAdapter(Protocol):
    def run_t_version_repro(
        self,
        *,
        run_id: str,
        ticket_id: str,
        t_version: str,
        deployment_topology: str,
        description: str,
        scenario: DemoScenario,
    ) -> ReproResult: ...

    def build_and_verify_patch(
        self,
        *,
        run_id: str,
        ticket_id: str,
        base_branch: str,
        build_mode: str,
        attempt: int,
        patch_content: str,
        cmake_decision: CMakeDecision | None = None,
        human_feedback: str | None = None,
    ) -> BuildVerifyResult: ...

    def run_targeted_check(
        self,
        *,
        run_id: str,
        deployment_topology: str,
        build_mode: str,
        description: str,
    ) -> TargetedCheckResult: ...


class CodingAgentAdapter(Protocol):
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
    ) -> CodingAgentPatchResult: ...


class GitAdapter(Protocol):
    def push_branch(
        self,
        *,
        fork_repo_url: str,
        branch: str,
        patch_content: str | None,
        user_context: UserContext | None = None,
    ) -> list[LogSpec]: ...

    def create_draft_mr(
        self,
        *,
        repo_key: str,
        repo_url: str,
        fork_repo_url: str,
        base_branch: str,
        fork_branch: str,
        ticket_id: str,
        title: str,
        t_version: str,
        deployment_topology: str,
        user_context: UserContext | None = None,
    ) -> tuple[list[LogSpec], MrInfo]: ...


class JenkinsAdapter(Protocol):
    def trigger_full_ci(
        self,
        *,
        repo_url: str,
        branch: str,
        baseline_branch: str,
        ticket_id: str,
        attempt: int,
    ) -> tuple[list[LogSpec], JenkinsStatusInfo]: ...

    def poll_ci_status(
        self,
        *,
        jenkins_info: JenkinsStatusInfo,
    ) -> JenkinsStatusInfo: ...

    def fetch_diff_cases(
        self,
        *,
        scenario: DemoScenario,
        attempt: int,
        force_clean: bool = False,
    ) -> list[JenkinsDiffCase]: ...


class FastGPTAdapter(Protocol):
    def analyze_intake(
        self,
        *,
        ticket_id: str,
        t_version: str,
        base_branch: str,
        deployment_topology: str,
        build_mode: str,
        description: str,
    ) -> tuple[list[LogSpec], JudgeResult]: ...

    def triage_ci_diffs(
        self,
        *,
        diff_cases: list[JenkinsDiffCase],
        has_regression: bool,
    ) -> tuple[list[LogSpec], JudgeResult]: ...

    def ingest_post_merge_kb(
        self,
        *,
        run_id: str,
        ticket_id: str,
        patch_content: str | None,
    ) -> tuple[list[LogSpec], JudgeResult]: ...


class NotifierAdapter(Protocol):
    def notify_waiting_human(
        self,
        *,
        run_id: str,
        ticket_id: str,
        stage_key: StageKey,
        attempt: int,
    ) -> None: ...

    def notify_stage_auto_passed(
        self,
        *,
        run_id: str,
        ticket_id: str,
        stage_key: StageKey,
        attempt: int,
    ) -> None: ...

    def notify_run_finished(
        self,
        *,
        run_id: str,
        ticket_id: str,
        status: str,
        mr_url: str | None = None,
    ) -> None: ...


@dataclass(frozen=True)
class AdapterBundle:
    sandbox: SandboxAdapter
    coding_agent: CodingAgentAdapter
    git: GitAdapter
    jenkins: JenkinsAdapter
    fastgpt: FastGPTAdapter
    notifier: NotifierAdapter
    mode: str = "mock"
    extra: dict[str, str] = field(default_factory=dict)
