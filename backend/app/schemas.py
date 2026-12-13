"""Pydantic schemas matching frontend/src/types/pipeline.ts in camelCase."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

CoreStageKey = Literal[
    "intake",
    "reproduce_t_version",
    "build_and_fix",
    "targeted_check",
    "jenkins_full_ci",
    "create_mr",
    "post_merge_sync",
]

ExtensionStageKey = Literal["ai_code_review", "ticket_auto_fill"]
StageKey = Literal[
    "intake",
    "reproduce_t_version",
    "build_and_fix",
    "targeted_check",
    "jenkins_full_ci",
    "create_mr",
    "post_merge_sync",
    "ai_code_review",
    "ticket_auto_fill",
]

StageStatus = Literal[
    "PENDING",
    "RUNNING",
    "WAITING_HUMAN",
    "PASSED",
    "REJECTED",
    "FAILED",
    "ABORTED",
    "SKIPPED",
]

RunStatus = Literal[
    "RUNNING",
    "WAITING_HUMAN",
    "REJECTED",
    "COMPLETED",
    "FAILED",
    "ABORTED",
]

GateMode = Literal["AUTO", "MANUAL"]
UserRole = Literal["viewer", "reviewer", "admin"]
HumanActionType = Literal[
    "APPROVE",
    "INTERVENE_STEER",
    "REJECT_WITH_FEEDBACK",
    "OVERRIDE_PATCH",
    "ROLLBACK_TO_FIX",
    "ABORT",
    "TOGGLE_GATE",
]
DemoScenario = Literal["A_SMOOTH", "B_AI_DRIFT_STEER", "C_JENKINS_REGRESSION"]
LogLevel = Literal["INFO", "WARN", "ERROR", "GDB", "MAKE", "CI", "HUMAN"]

CORE_STAGE_ORDER: list[StageKey] = [
    "intake",
    "reproduce_t_version",
    "build_and_fix",
    "targeted_check",
    "jenkins_full_ci",
    "create_mr",
    "post_merge_sync",
]

ALL_STAGE_ORDER: list[StageKey] = [
    *CORE_STAGE_ORDER,
    "ai_code_review",
    "ticket_auto_fill",
]

DEFAULT_STAGE_GATES: dict[StageKey, GateMode] = {
    "intake": "AUTO",
    "reproduce_t_version": "AUTO",
    "build_and_fix": "MANUAL",
    "targeted_check": "AUTO",
    "jenkins_full_ci": "MANUAL",
    "create_mr": "MANUAL",
    "post_merge_sync": "AUTO",
    "ai_code_review": "AUTO",
    "ticket_auto_fill": "MANUAL",
}


class CamelModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        from_attributes=True,
    )


class ChangedFileEntry(CamelModel):
    status: Literal["M", "A", "D", "R"]
    path: str


class CMakeDecision(CamelModel):
    need_cmake: bool
    reason: str
    estimated_minutes: int
    changed_files: list[ChangedFileEntry]


class LogLine(CamelModel):
    id: str
    ts: str
    level: LogLevel
    text: str


class GdbSnapshot(CamelModel):
    signal: str
    process_name: str
    pid: int
    thread_summary: str
    backtrace: list[str]
    locals: dict[str, str]


class TargetedCheckCase(CamelModel):
    name: str
    suite_path: str
    matched_by: str
    status: Literal["PASS", "FAIL"]
    duration_sec: float


class JenkinsDiffCase(CamelModel):
    case_name: str
    suite: str
    baseline_result: Literal["PASS", "FAIL"]
    mr_result: Literal["PASS", "FAIL"]
    verdict: Literal["FLAKY", "CODE_REGRESSION"]
    kb_match: str | None = None
    diff_snippet: str
    ai_reason: str


class JenkinsStatusInfo(CamelModel):
    job_name: str
    build_number: int
    build_url: str
    baseline_branch: str
    mr_fork_branch: str
    elapsed_minutes: int
    estimated_total_minutes: int
    poll_interval_minutes: int
    next_poll_in_minutes: int
    build_slot_released: bool
    external_state: Literal["QUEUED", "RUNNING", "COMPLETED_DIFFS", "COMPLETED_CLEAN"]
    diff_cases: list[JenkinsDiffCase] = Field(default_factory=list)


class KbReference(CamelModel):
    kb: Literal["KB-1", "KB-2"]
    ref_id: str
    title: str
    snippet: str


class JudgeResult(CamelModel):
    title: str
    verdict: str
    confidence_note: str
    summary: str
    kb_references: list[KbReference] = Field(default_factory=list)
    recommendations: list[str] = Field(default_factory=list)


class WorkspaceHoldInfo(CamelModel):
    held: bool
    node_host: str
    container_id: str
    workspace_path: str
    build_dir: str


class MrInfo(CamelModel):
    mr_number: str
    title: str
    upstream_target: str
    fork_source: str
    url: str
    body_markdown: str
    merged: bool


class StageAttemptSchema(CamelModel):
    attempt: int
    status: StageStatus
    started_at: str
    finished_at: str | None = None
    duration_label: str | None = None
    runner_node: str | None = None
    logs: list[LogLine] = Field(default_factory=list)
    patch_content: str | None = None
    is_cold_build: bool | None = None
    human_feedback: str | None = None
    workspace_hold: WorkspaceHoldInfo | None = None
    gdb_snapshot: GdbSnapshot | None = None
    targeted_check_command: str | None = None
    targeted_cases: list[TargetedCheckCase] | None = None
    jenkins_info: JenkinsStatusInfo | None = None
    judge: JudgeResult | None = None
    mr_info: MrInfo | None = None


class StageExecutionSchema(CamelModel):
    stage_key: StageKey
    status: StageStatus
    gate_mode: GateMode
    current_attempt: int
    attempts: list[StageAttemptSchema] = Field(default_factory=list)


class HumanActionRecordSchema(CamelModel):
    id: str
    stage_key: StageKey
    attempt: int
    operator_id: str
    operator_name: str
    operator_role: UserRole
    action_type: HumanActionType
    comment: str
    created_at: str


class GlobalPipelinePolicySchema(CamelModel):
    enable_im_bot_notify: bool
    im_bot_channel: str
    stage_gates: dict[StageKey, GateMode]
    updated_by: str
    updated_at: str


class PipelineRunSchema(CamelModel):
    id: str
    ticket_id: str
    title: str
    repo_key: str
    repo_url: str
    fork_repo_url: str
    base_branch: str
    fork_branch: str
    t_version: str
    deployment_topology: str
    build_mode: str
    description: str
    creator_id: str
    creator_name: str
    scenario: DemoScenario
    status: RunStatus
    current_stage: StageKey
    show_extension_stages: bool
    policy_snapshot: dict[StageKey, GateMode]
    stages: dict[StageKey, StageExecutionSchema]
    human_actions: list[HumanActionRecordSchema] = Field(default_factory=list)
    mr_url: str | None = None
    created_at: str
    updated_at: str


class RunnerNodeSchema(CamelModel):
    node_id: str
    hostname: str
    role_label: str
    cpu_model: str
    cpu_cores: int
    docker_version: str
    queues: list[str]
    max_concurrency: int
    active_tasks: int
    make_jobs_cap: int
    ccache_enabled: bool
    ccache_hit_rate: str
    status: Literal["ONLINE", "BUSY", "DRAINING"]
    last_heartbeat: str


class AuthUserSchema(CamelModel):
    id: str
    employee_no: str
    name: str
    role: UserRole


class CreateRunPayload(CamelModel):
    ticket_id: str
    title: str
    assignee: str = "张工"
    base_branch: str = "dev_storage"
    t_version: str = "508.0.T1.B300"
    deployment_topology: str = "distributed"
    build_mode: str = "release"
    description: str
    scenario: DemoScenario = "A_SMOOTH"
    show_extension_stages: bool = False
    stage_gates: dict[StageKey, GateMode] = Field(
        default_factory=lambda: dict(DEFAULT_STAGE_GATES)
    )


class HumanActionRequest(CamelModel):
    action_type: HumanActionType
    comment: str | None = None
    patch_content: str | None = None
    hold_workspace: bool | None = None


class ToggleGateRequest(CamelModel):
    gate_mode: GateMode | None = None


class ToggleExtensionsRequest(CamelModel):
    show_extension_stages: bool


class FastForwardJenkinsRequest(CamelModel):
    force_clean: bool = False


class UpdateNodeRequest(CamelModel):
    max_concurrency: int | None = Field(default=None, ge=1)
    make_jobs_cap: int | None = Field(default=None, ge=0)
    queues: list[str] | None = None
    status: Literal["ONLINE", "BUSY", "DRAINING"] | None = None


class NodeHeartbeatRequest(CamelModel):
    node_id: str
    hostname: str
    role_label: str = "编译节点（构建与 T 版复现）"
    cpu_model: str = "Intel(R) Xeon(R) Gold 6151 CPU @ 3.00GHz"
    cpu_cores: int = 16
    docker_version: str = "18.09.9"
    queues: list[str] = Field(default_factory=lambda: ["cpp_build", "t_repro"])
    max_concurrency: int = 1
    active_tasks: int = 0
    make_jobs_cap: int = 4
    ccache_enabled: bool = True
    ccache_hit_rate: str = "0%"
    status: Literal["ONLINE", "BUSY", "DRAINING"] = "ONLINE"


class WebhookFormPayload(CamelModel):
    ticket_id: str
    title: str
    description: str
    assignee: str = "张工"
    base_branch: str = "dev_storage"
    t_version: str = "508.0.T1.B300"
    deployment_topology: str = "distributed"
    build_mode: str = "release"
    show_extension_stages: bool = False
