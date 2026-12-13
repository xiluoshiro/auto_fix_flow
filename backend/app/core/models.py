"""SQLAlchemy ORM models for AutoFixFlow persistence."""

from __future__ import annotations

from sqlalchemy import (
    JSON,
    Boolean,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from .database import Base


class PipelineRunORM(Base):
    __tablename__ = "pipeline_runs"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    ticket_id: Mapped[str] = mapped_column(String(64), index=True)
    title: Mapped[str] = mapped_column(String(512))
    repo_key: Mapped[str] = mapped_column(String(128))
    repo_url: Mapped[str] = mapped_column(String(512))
    fork_repo_url: Mapped[str] = mapped_column(String(512))
    base_branch: Mapped[str] = mapped_column(String(128))
    fork_branch: Mapped[str] = mapped_column(String(128))
    t_version: Mapped[str] = mapped_column(String(128))
    deployment_topology: Mapped[str] = mapped_column(String(64))
    build_mode: Mapped[str] = mapped_column(String(64))
    description: Mapped[str] = mapped_column(Text)
    creator_id: Mapped[str] = mapped_column(String(64))
    creator_name: Mapped[str] = mapped_column(String(128))
    scenario: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(32), index=True)
    current_stage: Mapped[str] = mapped_column(String(64))
    show_extension_stages: Mapped[bool] = mapped_column(Boolean, default=False)
    policy_snapshot_json: Mapped[dict] = mapped_column(JSON)
    stages_state_json: Mapped[dict] = mapped_column(JSON)
    mr_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    created_at: Mapped[str] = mapped_column(String(32))
    updated_at: Mapped[str] = mapped_column(String(32), index=True)


class StageAttemptORM(Base):
    __tablename__ = "stage_attempts"
    __table_args__ = (
        UniqueConstraint("run_id", "stage_key", "attempt", name="uq_run_stage_attempt"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    run_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("pipeline_runs.id", ondelete="CASCADE"),
        index=True,
    )
    stage_key: Mapped[str] = mapped_column(String(64))
    attempt: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(32))
    started_at: Mapped[str] = mapped_column(String(32))
    finished_at: Mapped[str | None] = mapped_column(String(32), nullable=True)
    duration_label: Mapped[str | None] = mapped_column(String(32), nullable=True)
    runner_node: Mapped[str | None] = mapped_column(String(64), nullable=True)
    is_cold_build: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    human_feedback: Mapped[str | None] = mapped_column(Text, nullable=True)
    patch_content: Mapped[str | None] = mapped_column(Text, nullable=True)
    logs_json: Mapped[list] = mapped_column(JSON, default=list)
    workspace_hold_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    gdb_snapshot_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    targeted_check_command: Mapped[str | None] = mapped_column(String(512), nullable=True)
    targeted_cases_json: Mapped[list | None] = mapped_column(JSON, nullable=True)
    jenkins_info_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    judge_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    mr_info_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)


class HumanActionORM(Base):
    __tablename__ = "human_actions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    run_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("pipeline_runs.id", ondelete="CASCADE"),
        index=True,
    )
    stage_key: Mapped[str] = mapped_column(String(64))
    attempt: Mapped[int] = mapped_column(Integer)
    operator_id: Mapped[str] = mapped_column(String(64))
    operator_name: Mapped[str] = mapped_column(String(128))
    operator_role: Mapped[str] = mapped_column(String(32))
    action_type: Mapped[str] = mapped_column(String(64))
    comment: Mapped[str] = mapped_column(Text)
    created_at: Mapped[str] = mapped_column(String(32))


class GlobalPolicyORM(Base):
    __tablename__ = "global_policies"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    enable_im_bot_notify: Mapped[bool] = mapped_column(Boolean, default=True)
    im_bot_channel: Mapped[str] = mapped_column(String(128))
    stage_gates_json: Mapped[dict] = mapped_column(JSON)
    updated_by: Mapped[str] = mapped_column(String(128))
    updated_at: Mapped[str] = mapped_column(String(32))


class RunnerNodeORM(Base):
    __tablename__ = "runner_nodes"

    node_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    hostname: Mapped[str] = mapped_column(String(128))
    role_label: Mapped[str] = mapped_column(String(128))
    cpu_model: Mapped[str] = mapped_column(String(256))
    cpu_cores: Mapped[int] = mapped_column(Integer)
    docker_version: Mapped[str] = mapped_column(String(64))
    queues_json: Mapped[list] = mapped_column(JSON)
    max_concurrency: Mapped[int] = mapped_column(Integer)
    active_tasks: Mapped[int] = mapped_column(Integer)
    make_jobs_cap: Mapped[int] = mapped_column(Integer)
    ccache_enabled: Mapped[bool] = mapped_column(Boolean)
    ccache_hit_rate: Mapped[str] = mapped_column(String(32))
    status: Mapped[str] = mapped_column(String(32))
    last_heartbeat: Mapped[str] = mapped_column(String(64))
