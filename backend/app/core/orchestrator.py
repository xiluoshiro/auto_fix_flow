"""Deterministic 7-stage (+2 extension) state machine orchestrator."""

from __future__ import annotations

import asyncio
import copy
import datetime as dt
import os
import uuid
from pathlib import Path

from fastapi import HTTPException
from sqlalchemy import desc
from sqlalchemy.orm import Session

from ..adapters.interfaces import AdapterBundle, LogSpec, UserContext
from ..config import Settings
from ..schemas import (
    ALL_STAGE_ORDER,
    CORE_STAGE_ORDER,
    DEFAULT_STAGE_GATES,
    AuthUserSchema,
    CreateRunPayload,
    GateMode,
    GlobalPipelinePolicySchema,
    HumanActionRecordSchema,
    HumanActionRequest,
    LogLine,
    NodeHeartbeatRequest,
    PipelineRunSchema,
    RunnerNodeSchema,
    StageAttemptSchema,
    StageExecutionSchema,
    StageKey,
    UpdateNodeRequest,
    WebhookFormPayload,
)
from .database import SessionFactory
from .event_bus import SSEEventBus
from .gate_validator import validate_fix_patch, validate_override_patch
from .models import GlobalPolicyORM, HumanActionORM, PipelineRunORM, RunnerNodeORM, StageAttemptORM


def _now_time() -> str:
    return dt.datetime.now().strftime("%H:%M:%S")


def _now_datetime() -> str:
    return dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def _make_log(level: str, text: str) -> dict:
    return {
        "id": f"{int(dt.datetime.now().timestamp() * 1000)}-{uuid.uuid4().hex[:5]}",
        "ts": _now_time(),
        "level": level,
        "text": text,
    }


def _to_log_dicts(specs: list[LogSpec]) -> list[dict]:
    return [_make_log(spec.level, spec.text) for spec in specs]


class PipelineOrchestrator:
    """Thread-safe / asyncio-safe deterministic orchestrator for AutoFixFlow runs."""

    def __init__(
        self,
        session_factory: SessionFactory,
        adapters: AdapterBundle,
        event_bus: SSEEventBus,
        settings: Settings,
    ) -> None:
        self.session_factory = session_factory
        self.adapters = adapters
        self.event_bus = event_bus
        self.settings = settings
        self._tasks: dict[str, asyncio.Task[None]] = {}
        self._locks: dict[str, asyncio.Lock] = {}

    def _get_lock(self, run_id: str) -> asyncio.Lock:
        lock = self._locks.get(run_id)
        if lock is None:
            lock = asyncio.Lock()
            self._locks[run_id] = lock
        return lock

    def _cancel_run_task(self, run_id: str) -> None:
        task = self._tasks.pop(run_id, None)
        if task is not None and not task.done():
            task.cancel()

    async def shutdown(self) -> None:
        tasks = list(self._tasks.values())
        self._tasks.clear()
        for task in tasks:
            if not task.done():
                task.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)

    def _persist_patch_artifact(self, run_id: str, stage_key: str, attempt: int, patch_content: str) -> None:
        base_dir = Path(self.settings.artifact_dir) / run_id
        os.makedirs(base_dir, exist_ok=True)
        patch_path = base_dir / f"{stage_key}_a{attempt}.patch"
        patch_path.write_text(patch_content, encoding="utf-8")

    # ------------------------------------------------------------------
    # Serialization helpers
    # ------------------------------------------------------------------

    def load_run_schema(self, db: Session, run_id: str) -> PipelineRunSchema | None:
        run_orm = db.get(PipelineRunORM, run_id)
        if run_orm is None:
            return None

        attempt_rows = (
            db.query(StageAttemptORM)
            .filter(StageAttemptORM.run_id == run_id)
            .order_by(StageAttemptORM.attempt.asc(), StageAttemptORM.id.asc())
            .all()
        )
        attempts_by_stage: dict[str, list[StageAttemptSchema]] = {k: [] for k in ALL_STAGE_ORDER}
        for row in attempt_rows:
            attempts_by_stage.setdefault(row.stage_key, []).append(
                StageAttemptSchema(
                    attempt=row.attempt,
                    status=row.status,  # type: ignore[arg-type]
                    started_at=row.started_at,
                    finished_at=row.finished_at,
                    duration_label=row.duration_label,
                    runner_node=row.runner_node,
                    logs=[LogLine.model_validate(item) for item in (row.logs_json or [])],
                    patch_content=row.patch_content,
                    is_cold_build=row.is_cold_build,
                    human_feedback=row.human_feedback,
                    workspace_hold=row.workspace_hold_json,
                    gdb_snapshot=row.gdb_snapshot_json,
                    targeted_check_command=row.targeted_check_command,
                    targeted_cases=row.targeted_cases_json,
                    jenkins_info=row.jenkins_info_json,
                    judge=row.judge_json,
                    mr_info=row.mr_info_json,
                )
            )

        stages_state = run_orm.stages_state_json or {}
        policy_snapshot = run_orm.policy_snapshot_json or dict(DEFAULT_STAGE_GATES)
        stages_map: dict[StageKey, StageExecutionSchema] = {}
        for stage_key in ALL_STAGE_ORDER:
            meta = stages_state.get(stage_key, {})
            stages_map[stage_key] = StageExecutionSchema(
                stage_key=stage_key,
                status=meta.get("status", "PENDING"),
                gate_mode=meta.get("gateMode", policy_snapshot.get(stage_key, "MANUAL")),
                current_attempt=meta.get("currentAttempt", 0),
                attempts=attempts_by_stage.get(stage_key, []),
            )

        action_rows = (
            db.query(HumanActionORM)
            .filter(HumanActionORM.run_id == run_id)
            .order_by(desc(HumanActionORM.created_at), desc(HumanActionORM.id))
            .all()
        )
        actions = [
            HumanActionRecordSchema(
                id=a.id,
                stage_key=a.stage_key,  # type: ignore[arg-type]
                attempt=a.attempt,
                operator_id=a.operator_id,
                operator_name=a.operator_name,
                operator_role=a.operator_role,  # type: ignore[arg-type]
                action_type=a.action_type,  # type: ignore[arg-type]
                comment=a.comment,
                created_at=a.created_at,
            )
            for a in action_rows
        ]

        return PipelineRunSchema(
            id=run_orm.id,
            ticket_id=run_orm.ticket_id,
            title=run_orm.title,
            repo_key=run_orm.repo_key,
            repo_url=run_orm.repo_url,
            fork_repo_url=run_orm.fork_repo_url,
            base_branch=run_orm.base_branch,
            fork_branch=run_orm.fork_branch,
            t_version=run_orm.t_version,
            deployment_topology=run_orm.deployment_topology,
            build_mode=run_orm.build_mode,
            description=run_orm.description,
            creator_id=run_orm.creator_id,
            creator_name=run_orm.creator_name,
            scenario=run_orm.scenario,  # type: ignore[arg-type]
            status=run_orm.status,  # type: ignore[arg-type]
            current_stage=run_orm.current_stage,  # type: ignore[arg-type]
            show_extension_stages=run_orm.show_extension_stages,
            policy_snapshot=policy_snapshot,
            stages=stages_map,
            human_actions=actions,
            mr_url=run_orm.mr_url,
            created_at=run_orm.created_at,
            updated_at=run_orm.updated_at,
        )

    def _emit_run(self, run_schema: PipelineRunSchema) -> None:
        self.event_bus.publish_run_event(
            run_schema.id,
            "run_updated",
            run_schema.model_dump(by_alias=True),
        )

    def _get_next_stage(self, run_orm: PipelineRunORM, current_stage: StageKey) -> StageKey | None:
        order = ALL_STAGE_ORDER if run_orm.show_extension_stages else CORE_STAGE_ORDER
        try:
            idx = order.index(current_stage)
        except ValueError:
            return None
        if idx + 1 >= len(order):
            return None
        return order[idx + 1]

    # ------------------------------------------------------------------
    # Queries & policy / node management
    # ------------------------------------------------------------------

    def list_runs(self, status: str | None = None, q: str | None = None) -> list[PipelineRunSchema]:
        with self.session_factory() as db:
            query = db.query(PipelineRunORM).order_by(desc(PipelineRunORM.updated_at))
            if status and status != "ALL":
                query = query.filter(PipelineRunORM.status == status)
            rows = query.all()
            results: list[PipelineRunSchema] = []
            kw = (q or "").strip().lower()
            for row in rows:
                if kw:
                    haystack = f"{row.id} {row.ticket_id} {row.title} {row.t_version} {row.creator_name}".lower()
                    if kw not in haystack:
                        continue
                schema = self.load_run_schema(db, row.id)
                if schema is not None:
                    results.append(schema)
            return results

    def get_run(self, run_id: str) -> PipelineRunSchema:
        with self.session_factory() as db:
            schema = self.load_run_schema(db, run_id)
            if schema is None:
                raise HTTPException(status_code=404, detail=f"流水线 {run_id} 不存在")
            return schema

    def get_global_policy(self) -> GlobalPipelinePolicySchema:
        with self.session_factory() as db:
            policy = db.get(GlobalPolicyORM, "default")
            if policy is None:
                raise HTTPException(status_code=404, detail="全局策略尚未初始化")
            return GlobalPipelinePolicySchema(
                enable_im_bot_notify=policy.enable_im_bot_notify,
                im_bot_channel=policy.im_bot_channel,
                stage_gates=policy.stage_gates_json,
                updated_by=policy.updated_by,
                updated_at=policy.updated_at,
            )

    def update_global_policy(
        self, payload: GlobalPipelinePolicySchema, user: AuthUserSchema
    ) -> GlobalPipelinePolicySchema:
        with self.session_factory() as db:
            policy = db.get(GlobalPolicyORM, "default")
            now_str = _now_datetime()
            if policy is None:
                policy = GlobalPolicyORM(
                    id="default",
                    enable_im_bot_notify=payload.enable_im_bot_notify,
                    im_bot_channel=payload.im_bot_channel,
                    stage_gates_json=dict(payload.stage_gates),
                    updated_by=user.name,
                    updated_at=now_str,
                )
                db.add(policy)
            else:
                policy.enable_im_bot_notify = payload.enable_im_bot_notify
                policy.im_bot_channel = payload.im_bot_channel
                policy.stage_gates_json = dict(payload.stage_gates)
                policy.updated_by = user.name
                policy.updated_at = now_str
            db.commit()
            result = GlobalPipelinePolicySchema(
                enable_im_bot_notify=policy.enable_im_bot_notify,
                im_bot_channel=policy.im_bot_channel,
                stage_gates=policy.stage_gates_json,
                updated_by=policy.updated_by,
                updated_at=policy.updated_at,
            )
        self.event_bus.publish_global_event("policy_updated", result.model_dump(by_alias=True))
        return result

    def list_nodes(self) -> list[RunnerNodeSchema]:
        with self.session_factory() as db:
            rows = db.query(RunnerNodeORM).order_by(RunnerNodeORM.node_id.asc()).all()
            return [
                RunnerNodeSchema(
                    node_id=n.node_id,
                    hostname=n.hostname,
                    role_label=n.role_label,
                    cpu_model=n.cpu_model,
                    cpu_cores=n.cpu_cores,
                    docker_version=n.docker_version,
                    queues=list(n.queues_json or []),
                    max_concurrency=n.max_concurrency,
                    active_tasks=n.active_tasks,
                    make_jobs_cap=n.make_jobs_cap,
                    ccache_enabled=n.ccache_enabled,
                    ccache_hit_rate=n.ccache_hit_rate,
                    status=n.status,  # type: ignore[arg-type]
                    last_heartbeat=n.last_heartbeat,
                )
                for n in rows
            ]

    def update_node(self, node_id: str, patch: UpdateNodeRequest) -> RunnerNodeSchema:
        with self.session_factory() as db:
            node = db.get(RunnerNodeORM, node_id)
            if node is None:
                raise HTTPException(status_code=404, detail=f"执行节点 {node_id} 不存在")
            if patch.max_concurrency is not None:
                node.max_concurrency = patch.max_concurrency
            if patch.make_jobs_cap is not None:
                node.make_jobs_cap = patch.make_jobs_cap
            if patch.queues is not None:
                node.queues_json = list(patch.queues)
            if patch.status is not None:
                node.status = patch.status
            node.last_heartbeat = _now_datetime()
            db.commit()
        nodes = self.list_nodes()
        self.event_bus.publish_global_event("nodes_updated", [n.model_dump(by_alias=True) for n in nodes])
        return next(n for n in nodes if n.node_id == node_id)

    def upsert_node_heartbeat(self, hb: NodeHeartbeatRequest) -> RunnerNodeSchema:
        with self.session_factory() as db:
            node = db.get(RunnerNodeORM, hb.node_id)
            now_str = _now_datetime()
            if node is None:
                node = RunnerNodeORM(
                    node_id=hb.node_id,
                    hostname=hb.hostname,
                    role_label=hb.role_label,
                    cpu_model=hb.cpu_model,
                    cpu_cores=hb.cpu_cores,
                    docker_version=hb.docker_version,
                    queues_json=list(hb.queues),
                    max_concurrency=hb.max_concurrency,
                    active_tasks=hb.active_tasks,
                    make_jobs_cap=hb.make_jobs_cap,
                    ccache_enabled=hb.ccache_enabled,
                    ccache_hit_rate=hb.ccache_hit_rate,
                    status=hb.status,
                    last_heartbeat=now_str,
                )
                db.add(node)
            else:
                node.hostname = hb.hostname
                node.role_label = hb.role_label
                node.cpu_model = hb.cpu_model
                node.cpu_cores = hb.cpu_cores
                node.docker_version = hb.docker_version
                node.queues_json = list(hb.queues)
                node.max_concurrency = hb.max_concurrency
                node.active_tasks = hb.active_tasks
                node.make_jobs_cap = hb.make_jobs_cap
                node.ccache_enabled = hb.ccache_enabled
                node.ccache_hit_rate = hb.ccache_hit_rate
                node.status = hb.status
                node.last_heartbeat = now_str
            db.commit()
        nodes = self.list_nodes()
        self.event_bus.publish_global_event("nodes_updated", [n.model_dump(by_alias=True) for n in nodes])
        return next(n for n in nodes if n.node_id == hb.node_id)

    # ------------------------------------------------------------------
    # Run lifecycle & stage progression
    # ------------------------------------------------------------------

    async def create_run(self, payload: CreateRunPayload, user: AuthUserSchema) -> PipelineRunSchema:
        with self.session_factory() as db:
            global_policy = db.get(GlobalPolicyORM, "default")
            base_gates = (
                dict(global_policy.stage_gates_json)
                if global_policy is not None
                else dict(DEFAULT_STAGE_GATES)
            )
            snapshot_gates = {**base_gates, **payload.stage_gates}
            run_count = db.query(PipelineRunORM).count()
            run_id = f"RUN-2026-{1043 + run_count}-{uuid.uuid4().hex[:4]}"
            ticket_id = payload.ticket_id.strip() or f"BUG-{9000 + run_count}"
            now_str = _now_datetime()

            stages_state = {
                key: {
                    "stageKey": key,
                    "status": "PENDING",
                    "gateMode": snapshot_gates.get(key, "MANUAL"),
                    "currentAttempt": 0,
                }
                for key in ALL_STAGE_ORDER
            }

            run_orm = PipelineRunORM(
                id=run_id,
                ticket_id=ticket_id,
                title=payload.title.strip(),
                repo_key=self.settings.fixed_repo_key,
                repo_url=self.settings.fixed_repo_url,
                fork_repo_url=self.settings.fixed_fork_repo_url,
                base_branch=payload.base_branch.strip() or self.settings.default_base_branch,
                fork_branch=f"ai-check/{ticket_id}",
                t_version=payload.t_version.strip() or "508.0.T1.B300",
                deployment_topology=payload.deployment_topology or "distributed",
                build_mode=payload.build_mode or "release",
                description=payload.description.strip(),
                creator_id=user.id,
                creator_name=payload.assignee.strip() or user.name,
                scenario=payload.scenario,
                status="RUNNING",
                current_stage="intake",
                show_extension_stages=payload.show_extension_stages,
                policy_snapshot_json=snapshot_gates,
                stages_state_json=stages_state,
                created_at=now_str,
                updated_at=now_str,
            )
            db.add(run_orm)
            db.commit()

        await self._schedule_stage(run_id, "intake", user=user)
        return self.get_run(run_id)

    async def create_run_from_webhook(self, payload: WebhookFormPayload) -> PipelineRunSchema:
        policy = self.get_global_policy()
        create_payload = CreateRunPayload(
            ticket_id=payload.ticket_id,
            title=payload.title,
            assignee=payload.assignee,
            base_branch=payload.base_branch,
            t_version=payload.t_version,
            deployment_topology=payload.deployment_topology,
            build_mode=payload.build_mode,
            description=payload.description,
            scenario="A_SMOOTH",
            show_extension_stages=payload.show_extension_stages,
            stage_gates=policy.stage_gates,
        )
        system_user = AuthUserSchema(
            id="webhook-intake",
            employee_no="BOT-FORM",
            name=payload.assignee or "外部表单",
            role="reviewer",
        )
        return await self.create_run(create_payload, system_user)

    async def toggle_gate(
        self,
        run_id: str,
        stage_key: StageKey,
        gate_mode: GateMode | None,
        user: AuthUserSchema,
    ) -> PipelineRunSchema:
        async with self._get_lock(run_id):
            with self.session_factory() as db:
                run_orm = db.get(PipelineRunORM, run_id)
                if run_orm is None:
                    raise HTTPException(status_code=404, detail=f"流水线 {run_id} 不存在")

                stages_state = copy.deepcopy(run_orm.stages_state_json or {})
                stage_meta = stages_state.get(stage_key)
                if stage_meta is None:
                    raise HTTPException(status_code=400, detail=f"未知阶段: {stage_key}")
                if stage_meta.get("status") in {"PASSED", "ABORTED"}:
                    raise HTTPException(status_code=409, detail="已完成或已终止的阶段不可切换检查点")

                current_mode = stage_meta.get("gateMode", "MANUAL")
                next_mode: GateMode = gate_mode or ("MANUAL" if current_mode == "AUTO" else "AUTO")
                stage_meta["gateMode"] = next_mode
                stages_state[stage_key] = stage_meta

                policy_snapshot = dict(run_orm.policy_snapshot_json or {})
                policy_snapshot[stage_key] = next_mode
                now_str = _now_datetime()

                run_orm.stages_state_json = stages_state
                run_orm.policy_snapshot_json = policy_snapshot
                run_orm.updated_at = now_str

                db.add(
                    HumanActionORM(
                        id=f"act-{uuid.uuid4().hex[:10]}",
                        run_id=run_id,
                        stage_key=stage_key,
                        attempt=max(1, int(stage_meta.get("currentAttempt", 0))),
                        operator_id=user.id,
                        operator_name=user.name,
                        operator_role=user.role,
                        action_type="TOGGLE_GATE",
                        comment=f"切换检查点模式为 {'自动通过' if next_mode == 'AUTO' else '人工审批'}",
                        created_at=now_str,
                    )
                )
                db.commit()
                schema = self.load_run_schema(db, run_id)
                assert schema is not None

        self._emit_run(schema)
        return schema

    async def toggle_extensions(self, run_id: str, enabled: bool) -> PipelineRunSchema:
        async with self._get_lock(run_id):
            with self.session_factory() as db:
                run_orm = db.get(PipelineRunORM, run_id)
                if run_orm is None:
                    raise HTTPException(status_code=404, detail=f"流水线 {run_id} 不存在")
                run_orm.show_extension_stages = enabled
                run_orm.updated_at = _now_datetime()
                db.commit()
                schema = self.load_run_schema(db, run_id)
                assert schema is not None
        self._emit_run(schema)
        return schema

    async def _schedule_stage(
        self,
        run_id: str,
        stage_key: StageKey,
        *,
        human_feedback: str | None = None,
        hold_workspace: bool = False,
        force_success: bool = False,
        user: AuthUserSchema | None = None,
    ) -> None:
        self._cancel_run_task(run_id)
        async with self._get_lock(run_id):
            with self.session_factory() as db:
                run_orm = db.get(PipelineRunORM, run_id)
                if run_orm is None or run_orm.status == "ABORTED":
                    return
                stages_state = copy.deepcopy(run_orm.stages_state_json or {})
                stage_meta = stages_state[stage_key]
                next_attempt = int(stage_meta.get("currentAttempt", 0)) + 1
                is_cold = stage_key == "build_and_fix" and next_attempt == 1
                now_str = _now_datetime()

                stage_meta["status"] = "RUNNING"
                stage_meta["currentAttempt"] = next_attempt
                stages_state[stage_key] = stage_meta
                run_orm.current_stage = stage_key
                run_orm.status = "RUNNING"
                run_orm.stages_state_json = stages_state
                run_orm.updated_at = now_str

                runner_node = (
                    "node-ctrl-01"
                    if stage_key in {"intake", "create_mr", "post_merge_sync"}
                    else "node-build-03"
                )
                workspace_hold = (
                    {
                        "held": bool(hold_workspace),
                        "nodeHost": "builder-xeon-03.internal",
                        "containerId": f"af_cpp_{run_orm.ticket_id}_a{next_attempt}",
                        "workspacePath": f"/var/lib/autofix/workspaces/{run_id}/src",
                        "buildDir": f"/var/lib/autofix/workspaces/{run_id}/build",
                    }
                    if stage_key == "build_and_fix"
                    else None
                )
                init_msg = (
                    f"[{stage_key}] 启动第 {next_attempt} 轮执行"
                    + (f"（携带人工指令：{human_feedback}）" if human_feedback else "")
                )

                db.add(
                    StageAttemptORM(
                        run_id=run_id,
                        stage_key=stage_key,
                        attempt=next_attempt,
                        status="RUNNING",
                        started_at=now_str,
                        runner_node=runner_node,
                        is_cold_build=is_cold if stage_key == "build_and_fix" else None,
                        human_feedback=human_feedback,
                        workspace_hold_json=workspace_hold,
                        logs_json=[_make_log("INFO", init_msg)],
                    )
                )
                db.commit()
                schema = self.load_run_schema(db, run_id)
                assert schema is not None

        self._emit_run(schema)

        task = asyncio.create_task(
            self._run_stage_loop(
                run_id=run_id,
                stage_key=stage_key,
                attempt_num=next_attempt,
                human_feedback=human_feedback,
                force_success=force_success,
                user=user,
            )
        )
        self._tasks[run_id] = task

    async def _run_stage_loop(
        self,
        *,
        run_id: str,
        stage_key: StageKey,
        attempt_num: int,
        human_feedback: str | None,
        force_success: bool,
        user: AuthUserSchema | None,
    ) -> None:
        delay_sec = max(0.0, self.settings.mock_step_delay_ms / 1000.0)
        try:
            with self.session_factory() as db:
                run_orm = db.get(PipelineRunORM, run_id)
                if run_orm is None:
                    return
                run_snapshot = {
                    "ticket_id": run_orm.ticket_id,
                    "title": run_orm.title,
                    "repo_key": run_orm.repo_key,
                    "repo_url": run_orm.repo_url,
                    "fork_repo_url": run_orm.fork_repo_url,
                    "base_branch": run_orm.base_branch,
                    "t_version": run_orm.t_version,
                    "deployment_topology": run_orm.deployment_topology,
                    "build_mode": run_orm.build_mode,
                    "description": run_orm.description,
                    "scenario": run_orm.scenario,
                }

            user_ctx = (
                UserContext(employee_no=user.employee_no, user_name=user.name)
                if user is not None
                else None
            )

            # Execute stage adapter via worker thread so blocking Celery/opencode calls never freeze SSE/API
            stage_artifacts: dict[str, object] = {}
            drifted = False
            logs_to_stream: list[LogSpec] = []

            if stage_key == "intake":
                logs_to_stream, judge = await asyncio.to_thread(
                    self.adapters.fastgpt.analyze_intake,
                    ticket_id=run_snapshot["ticket_id"],
                    t_version=run_snapshot["t_version"],
                    base_branch=run_snapshot["base_branch"],
                    deployment_topology=run_snapshot["deployment_topology"],
                    build_mode=run_snapshot["build_mode"],
                    description=run_snapshot["description"],
                )
                stage_artifacts["judge_json"] = judge.model_dump(by_alias=True)

            elif stage_key == "reproduce_t_version":
                repro = await asyncio.to_thread(
                    self.adapters.sandbox.run_t_version_repro,
                    run_id=run_id,
                    ticket_id=run_snapshot["ticket_id"],
                    t_version=run_snapshot["t_version"],
                    deployment_topology=run_snapshot["deployment_topology"],
                    description=run_snapshot["description"],
                    scenario=run_snapshot["scenario"],  # type: ignore[arg-type]
                )
                logs_to_stream = repro.logs
                stage_artifacts["gdb_snapshot_json"] = repro.gdb_snapshot.model_dump(by_alias=True)
                stage_artifacts["runner_node"] = repro.runner_node

            elif stage_key == "build_and_fix":
                agent_res = await asyncio.to_thread(
                    self.adapters.coding_agent.generate_fix_patch,
                    run_id=run_id,
                    ticket_id=run_snapshot["ticket_id"],
                    description=run_snapshot["description"],
                    scenario=run_snapshot["scenario"],  # type: ignore[arg-type]
                    attempt=attempt_num,
                    human_feedback=human_feedback,
                    force_success=force_success,
                    user_context=user_ctx,
                )
                logs_to_stream.extend(agent_res.logs)
                if agent_res.drifted or agent_res.patch_content is None:
                    drifted = True
                else:
                    guard = validate_fix_patch(agent_res.patch_content)
                    if not guard.valid:
                        logs_to_stream.append(
                            LogSpec(
                                "ERROR",
                                f"[gate-validator] 拦截非法补丁: {'; '.join(guard.errors)}",
                            )
                        )
                        stage_artifacts["guard_failed"] = "; ".join(guard.errors)
                    else:
                        verify = await asyncio.to_thread(
                            self.adapters.sandbox.build_and_verify_patch,
                            run_id=run_id,
                            ticket_id=run_snapshot["ticket_id"],
                            base_branch=run_snapshot["base_branch"],
                            build_mode=run_snapshot["build_mode"],
                            attempt=attempt_num,
                            patch_content=agent_res.patch_content,
                            human_feedback=human_feedback,
                        )
                        logs_to_stream.extend(verify.logs)
                        stage_artifacts["patch_content"] = verify.patch_content
                        stage_artifacts["judge_json"] = verify.judge.model_dump(by_alias=True)
                        stage_artifacts["runner_node"] = verify.runner_node
                        self._persist_patch_artifact(
                            run_id, stage_key, attempt_num, verify.patch_content
                        )

            elif stage_key == "targeted_check":
                chk = await asyncio.to_thread(
                    self.adapters.sandbox.run_targeted_check,
                    run_id=run_id,
                    deployment_topology=run_snapshot["deployment_topology"],
                    build_mode=run_snapshot["build_mode"],
                    description=run_snapshot["description"],
                )
                logs_to_stream = chk.logs
                stage_artifacts["targeted_check_command"] = chk.command
                stage_artifacts["targeted_cases_json"] = [
                    c.model_dump(by_alias=True) for c in chk.cases
                ]

            elif stage_key == "jenkins_full_ci":
                logs_to_stream, j_info = await asyncio.to_thread(
                    self.adapters.jenkins.trigger_full_ci,
                    repo_url=run_snapshot["fork_repo_url"],
                    branch=f"ai-check/{run_snapshot['ticket_id']}",
                    baseline_branch=run_snapshot["base_branch"],
                    ticket_id=run_snapshot["ticket_id"],
                    attempt=attempt_num,
                )
                stage_artifacts["jenkins_info_json"] = j_info.model_dump(by_alias=True)
                stage_artifacts["runner_node"] = "jenkins-ci-cluster"

            elif stage_key == "create_mr":
                fork_fix_branch = f"ai-fix/{run_snapshot['ticket_id']}"
                logs_to_stream, mr_info = await asyncio.to_thread(
                    self.adapters.git.create_draft_mr,
                    repo_key=run_snapshot["repo_key"],
                    repo_url=run_snapshot["repo_url"],
                    fork_repo_url=run_snapshot["fork_repo_url"],
                    base_branch=run_snapshot["base_branch"],
                    fork_branch=fork_fix_branch,
                    ticket_id=run_snapshot["ticket_id"],
                    title=run_snapshot["title"],
                    t_version=run_snapshot["t_version"],
                    deployment_topology=run_snapshot["deployment_topology"],
                    user_context=user_ctx,
                )
                stage_artifacts["mr_info_json"] = mr_info.model_dump(by_alias=True)
                stage_artifacts["mr_url"] = mr_info.url
                stage_artifacts["fork_branch"] = fork_fix_branch

            elif stage_key == "post_merge_sync":
                # Remains pending until MR merged event triggers ingest
                pass

            elif stage_key == "ai_code_review":
                logs_to_stream = [
                    LogSpec("CI", "[review-skill] 拉取最新提交并 cherry-pick MR，启动独立 AI 检视..."),
                    LogSpec("INFO", "[review-skill] 检视完成，已通过 GitHub API 与 IM Bot 推送检视意见"),
                ]

            elif stage_key == "ticket_auto_fill":
                logs_to_stream = [
                    LogSpec("INFO", "[ticket-fill] 自动回填问题单「问题归属」「根因分析」「修改影响」字段完成")
                ]

            # Stream logs step-by-step without holding DB sessions across sleep
            for spec in logs_to_stream:
                if delay_sec > 0:
                    await asyncio.sleep(delay_sec)
                async with self._get_lock(run_id):
                    with self.session_factory() as db:
                        run_orm = db.get(PipelineRunORM, run_id)
                        att = (
                            db.query(StageAttemptORM)
                            .filter(
                                StageAttemptORM.run_id == run_id,
                                StageAttemptORM.stage_key == stage_key,
                                StageAttemptORM.attempt == attempt_num,
                            )
                            .first()
                        )
                        if (
                            run_orm is None
                            or run_orm.status == "ABORTED"
                            or att is None
                            or att.status != "RUNNING"
                        ):
                            return
                        logs = list(att.logs_json or [])
                        logs.append(_make_log(spec.level, spec.text))
                        att.logs_json = logs
                        run_orm.updated_at = _now_datetime()
                        db.commit()
                        schema = self.load_run_schema(db, run_id)
                        assert schema is not None
                self._emit_run(schema)

            if drifted:
                # Hold in RUNNING state so human can click INTERVENE_STEER
                return

            if delay_sec > 0:
                await asyncio.sleep(delay_sec)

            await self._complete_stage_execution(
                run_id=run_id,
                stage_key=stage_key,
                attempt_num=attempt_num,
                stage_artifacts=stage_artifacts,
                user=user,
            )
        except asyncio.CancelledError:
            return

    async def _complete_stage_execution(
        self,
        *,
        run_id: str,
        stage_key: StageKey,
        attempt_num: int,
        stage_artifacts: dict[str, object],
        user: AuthUserSchema | None,
    ) -> None:
        next_stage: StageKey | None = None
        async with self._get_lock(run_id):
            with self.session_factory() as db:
                run_orm = db.get(PipelineRunORM, run_id)
                att = (
                    db.query(StageAttemptORM)
                    .filter(
                        StageAttemptORM.run_id == run_id,
                        StageAttemptORM.stage_key == stage_key,
                        StageAttemptORM.attempt == attempt_num,
                    )
                    .first()
                )
                if (
                    run_orm is None
                    or run_orm.status == "ABORTED"
                    or att is None
                    or att.status != "RUNNING"
                ):
                    return

                stages_state = copy.deepcopy(run_orm.stages_state_json or {})
                stage_meta = stages_state[stage_key]
                now_str = _now_datetime()

                if "runner_node" in stage_artifacts:
                    att.runner_node = str(stage_artifacts["runner_node"])
                if "patch_content" in stage_artifacts:
                    att.patch_content = str(stage_artifacts["patch_content"])
                if "gdb_snapshot_json" in stage_artifacts:
                    att.gdb_snapshot_json = stage_artifacts["gdb_snapshot_json"]  # type: ignore[assignment]
                if "targeted_check_command" in stage_artifacts:
                    att.targeted_check_command = str(stage_artifacts["targeted_check_command"])
                if "targeted_cases_json" in stage_artifacts:
                    att.targeted_cases_json = stage_artifacts["targeted_cases_json"]  # type: ignore[assignment]
                if "jenkins_info_json" in stage_artifacts:
                    att.jenkins_info_json = stage_artifacts["jenkins_info_json"]  # type: ignore[assignment]
                if "judge_json" in stage_artifacts:
                    att.judge_json = stage_artifacts["judge_json"]  # type: ignore[assignment]
                if "mr_info_json" in stage_artifacts:
                    att.mr_info_json = stage_artifacts["mr_info_json"]  # type: ignore[assignment]
                if "mr_url" in stage_artifacts:
                    run_orm.mr_url = str(stage_artifacts["mr_url"])
                if "fork_branch" in stage_artifacts:
                    run_orm.fork_branch = str(stage_artifacts["fork_branch"])

                # Guardrail rejection or retry limit circuit breaker
                if "guard_failed" in stage_artifacts:
                    logs = list(att.logs_json or [])
                    if attempt_num >= self.settings.max_stage_retries:
                        logs.append(
                            _make_log(
                                "WARN",
                                f"[circuit-breaker] 已达到单阶段重试上限 ({self.settings.max_stage_retries})，强制挂起等待人工介入",
                            )
                        )
                    att.logs_json = logs
                    att.status = "WAITING_HUMAN"
                    stage_meta["status"] = "WAITING_HUMAN"
                    run_orm.status = "WAITING_HUMAN"
                    run_orm.stages_state_json = stages_state
                    run_orm.updated_at = now_str
                    db.commit()
                    schema = self.load_run_schema(db, run_id)
                    assert schema is not None
                    self._emit_run(schema)
                    return

                # Special slow outer loop stages
                if stage_key == "jenkins_full_ci":
                    att.status = "RUNNING"
                    stage_meta["status"] = "RUNNING"
                    run_orm.status = "RUNNING"
                    run_orm.stages_state_json = stages_state
                    run_orm.updated_at = now_str
                    db.commit()
                    schema = self.load_run_schema(db, run_id)
                    assert schema is not None
                    self._emit_run(schema)
                    return

                if stage_key == "post_merge_sync":
                    att.status = "PENDING"
                    stage_meta["status"] = "PENDING"
                    run_orm.status = "COMPLETED"
                    run_orm.stages_state_json = stages_state
                    run_orm.updated_at = now_str
                    db.commit()
                    schema = self.load_run_schema(db, run_id)
                    assert schema is not None
                    self._emit_run(schema)
                    self.adapters.notifier.notify_run_finished(
                        run_id=run_id,
                        ticket_id=run_orm.ticket_id,
                        status="COMPLETED",
                        mr_url=run_orm.mr_url,
                    )
                    return

                gate_mode = stage_meta.get("gateMode", "MANUAL")
                logs = list(att.logs_json or [])
                if gate_mode == "MANUAL":
                    att.status = "WAITING_HUMAN"
                    stage_meta["status"] = "WAITING_HUMAN"
                    run_orm.status = "WAITING_HUMAN"
                    logs.append(_make_log("HUMAN", "[gate] 当前步骤需人工审批确认"))
                    att.logs_json = logs
                    self.adapters.notifier.notify_waiting_human(
                        run_id=run_id,
                        ticket_id=run_orm.ticket_id,
                        stage_key=stage_key,
                        attempt=attempt_num,
                    )
                else:
                    att.status = "PASSED"
                    att.finished_at = now_str
                    att.duration_label = "18s"
                    stage_meta["status"] = "PASSED"
                    logs.append(_make_log("INFO", "[gate] 检查点配置为自动通过，继续执行下一步"))
                    att.logs_json = logs
                    db.add(
                        HumanActionORM(
                            id=f"act-{uuid.uuid4().hex[:10]}",
                            run_id=run_id,
                            stage_key=stage_key,
                            attempt=attempt_num,
                            operator_id="system",
                            operator_name="自动策略",
                            operator_role="admin",
                            action_type="APPROVE",
                            comment="检查点为自动模式，已自动放行",
                            created_at=now_str,
                        )
                    )
                    self.adapters.notifier.notify_stage_auto_passed(
                        run_id=run_id,
                        ticket_id=run_orm.ticket_id,
                        stage_key=stage_key,
                        attempt=attempt_num,
                    )
                    next_stage = self._get_next_stage(run_orm, stage_key)
                    if next_stage is None:
                        run_orm.status = "COMPLETED"

                run_orm.stages_state_json = stages_state
                run_orm.updated_at = now_str
                db.commit()
                schema = self.load_run_schema(db, run_id)
                assert schema is not None

        self._emit_run(schema)

        if next_stage is not None:
            await self._schedule_stage(run_id, next_stage, user=user)

    # ------------------------------------------------------------------
    # Human interventions & mock triggers
    # ------------------------------------------------------------------

    async def perform_human_action(
        self,
        run_id: str,
        stage_key: StageKey,
        req: HumanActionRequest,
        user: AuthUserSchema,
    ) -> PipelineRunSchema:
        action = req.action_type

        if action == "ABORT":
            self._cancel_run_task(run_id)
            async with self._get_lock(run_id):
                with self.session_factory() as db:
                    run_orm = db.get(PipelineRunORM, run_id)
                    if run_orm is None:
                        raise HTTPException(status_code=404, detail=f"流水线 {run_id} 不存在")
                    stages_state = copy.deepcopy(run_orm.stages_state_json or {})
                    stage_meta = stages_state[stage_key]
                    attempt_num = max(1, int(stage_meta.get("currentAttempt", 0)))
                    now_str = _now_datetime()

                    att = (
                        db.query(StageAttemptORM)
                        .filter(
                            StageAttemptORM.run_id == run_id,
                            StageAttemptORM.stage_key == stage_key,
                            StageAttemptORM.attempt == attempt_num,
                        )
                        .first()
                    )
                    if att is not None:
                        att.status = "ABORTED"
                        att.finished_at = now_str
                        logs = list(att.logs_json or [])
                        logs.append(
                            _make_log(
                                "HUMAN",
                                f"[abort] 人工接管终止流水线: {req.comment or '转为线下手工处理'}",
                            )
                        )
                        att.logs_json = logs

                    stage_meta["status"] = "ABORTED"
                    stages_state[stage_key] = stage_meta
                    run_orm.status = "ABORTED"
                    run_orm.stages_state_json = stages_state
                    run_orm.updated_at = now_str
                    db.add(
                        HumanActionORM(
                            id=f"act-{uuid.uuid4().hex[:10]}",
                            run_id=run_id,
                            stage_key=stage_key,
                            attempt=attempt_num,
                            operator_id=user.id,
                            operator_name=user.name,
                            operator_role=user.role,
                            action_type="ABORT",
                            comment=req.comment or "人工终止并释放编译槽位",
                            created_at=now_str,
                        )
                    )
                    db.commit()
                    schema = self.load_run_schema(db, run_id)
                    assert schema is not None
                    ticket_id = run_orm.ticket_id

            self.adapters.notifier.notify_run_finished(
                run_id=run_id, ticket_id=ticket_id, status="ABORTED"
            )
            self._emit_run(schema)
            return schema

        if action == "APPROVE":
            next_stage: StageKey | None = None
            async with self._get_lock(run_id):
                with self.session_factory() as db:
                    run_orm = db.get(PipelineRunORM, run_id)
                    if run_orm is None:
                        raise HTTPException(status_code=404, detail=f"流水线 {run_id} 不存在")
                    stages_state = copy.deepcopy(run_orm.stages_state_json or {})
                    stage_meta = stages_state[stage_key]
                    attempt_num = max(1, int(stage_meta.get("currentAttempt", 0)))
                    now_str = _now_datetime()

                    att = (
                        db.query(StageAttemptORM)
                        .filter(
                            StageAttemptORM.run_id == run_id,
                            StageAttemptORM.stage_key == stage_key,
                            StageAttemptORM.attempt == attempt_num,
                        )
                        .first()
                    )
                    if att is not None:
                        att.status = "PASSED"
                        att.finished_at = now_str
                        logs = list(att.logs_json or [])
                        logs.append(
                            _make_log("HUMAN", f"[approve] {user.name} 审批通过，放行下一阶段")
                        )
                        att.logs_json = logs

                    stage_meta["status"] = "PASSED"
                    stages_state[stage_key] = stage_meta
                    next_stage = self._get_next_stage(run_orm, stage_key)
                    if next_stage is None:
                        run_orm.status = "COMPLETED"
                    run_orm.stages_state_json = stages_state
                    run_orm.updated_at = now_str
                    db.add(
                        HumanActionORM(
                            id=f"act-{uuid.uuid4().hex[:10]}",
                            run_id=run_id,
                            stage_key=stage_key,
                            attempt=attempt_num,
                            operator_id=user.id,
                            operator_name=user.name,
                            operator_role=user.role,
                            action_type="APPROVE",
                            comment=req.comment or "人工审批放行",
                            created_at=now_str,
                        )
                    )
                    db.commit()
                    schema = self.load_run_schema(db, run_id)
                    assert schema is not None

            self._emit_run(schema)
            if next_stage is not None:
                await self._schedule_stage(run_id, next_stage, force_success=True, user=user)
                return self.get_run(run_id)
            return schema

        if action in {"INTERVENE_STEER", "REJECT_WITH_FEEDBACK"}:
            self._cancel_run_task(run_id)
            comment = (req.comment or "").strip() or "按人工指定方向重新定位"
            async with self._get_lock(run_id):
                with self.session_factory() as db:
                    run_orm = db.get(PipelineRunORM, run_id)
                    if run_orm is None:
                        raise HTTPException(status_code=404, detail=f"流水线 {run_id} 不存在")
                    stages_state = copy.deepcopy(run_orm.stages_state_json or {})
                    stage_meta = stages_state[stage_key]
                    attempt_num = max(1, int(stage_meta.get("currentAttempt", 0)))
                    now_str = _now_datetime()

                    att = (
                        db.query(StageAttemptORM)
                        .filter(
                            StageAttemptORM.run_id == run_id,
                            StageAttemptORM.stage_key == stage_key,
                            StageAttemptORM.attempt == attempt_num,
                        )
                        .first()
                    )
                    if att is not None:
                        att.status = "FAILED"
                        att.finished_at = now_str
                        if att.workspace_hold_json and req.hold_workspace:
                            wh = dict(att.workspace_hold_json)
                            wh["held"] = True
                            att.workspace_hold_json = wh
                        logs = list(att.logs_json or [])
                        logs.append(
                            _make_log(
                                "HUMAN",
                                f"[intervene] 人工打断跑偏任务，注入高优先级提示: {comment}"
                                if action == "INTERVENE_STEER"
                                else f"[reject] 检查点打回重修: {comment}",
                            )
                        )
                        att.logs_json = logs

                    stage_meta["status"] = "FAILED"
                    stages_state[stage_key] = stage_meta
                    run_orm.stages_state_json = stages_state
                    run_orm.updated_at = now_str
                    db.add(
                        HumanActionORM(
                            id=f"act-{uuid.uuid4().hex[:10]}",
                            run_id=run_id,
                            stage_key=stage_key,
                            attempt=attempt_num,
                            operator_id=user.id,
                            operator_name=user.name,
                            operator_role=user.role,
                            action_type=action,
                            comment=comment,
                            created_at=now_str,
                        )
                    )
                    db.commit()
                    schema = self.load_run_schema(db, run_id)
                    assert schema is not None

            self._emit_run(schema)
            await self._schedule_stage(
                run_id,
                stage_key,
                human_feedback=comment,
                hold_workspace=bool(req.hold_workspace),
                force_success=True,
                user=user,
            )
            return self.get_run(run_id)

        if action == "ROLLBACK_TO_FIX":
            self._cancel_run_task(run_id)
            comment = (req.comment or "").strip() or "Jenkins 全量对比发现 MR 回归差异，回退至 build_and_fix 重修"
            async with self._get_lock(run_id):
                with self.session_factory() as db:
                    run_orm = db.get(PipelineRunORM, run_id)
                    if run_orm is None:
                        raise HTTPException(status_code=404, detail=f"流水线 {run_id} 不存在")
                    stages_state = copy.deepcopy(run_orm.stages_state_json or {})
                    ci_meta = stages_state["jenkins_full_ci"]
                    attempt_num = max(1, int(ci_meta.get("currentAttempt", 0)))
                    now_str = _now_datetime()

                    att = (
                        db.query(StageAttemptORM)
                        .filter(
                            StageAttemptORM.run_id == run_id,
                            StageAttemptORM.stage_key == "jenkins_full_ci",
                            StageAttemptORM.attempt == attempt_num,
                        )
                        .first()
                    )
                    if att is not None:
                        att.status = "FAILED"
                        att.finished_at = now_str
                        logs = list(att.logs_json or [])
                        logs.append(_make_log("HUMAN", f"[rollback] {comment}"))
                        att.logs_json = logs

                    ci_meta["status"] = "FAILED"
                    stages_state["jenkins_full_ci"] = ci_meta
                    stages_state["targeted_check"]["status"] = "PENDING"
                    run_orm.stages_state_json = stages_state
                    run_orm.updated_at = now_str
                    db.add(
                        HumanActionORM(
                            id=f"act-{uuid.uuid4().hex[:10]}",
                            run_id=run_id,
                            stage_key="jenkins_full_ci",
                            attempt=attempt_num,
                            operator_id=user.id,
                            operator_name=user.name,
                            operator_role=user.role,
                            action_type="ROLLBACK_TO_FIX",
                            comment=comment,
                            created_at=now_str,
                        )
                    )
                    db.commit()
                    schema = self.load_run_schema(db, run_id)
                    assert schema is not None

            self._emit_run(schema)
            await self._schedule_stage(
                run_id,
                "build_and_fix",
                human_feedback=f"Jenkins 回归修复提示：{comment}",
                force_success=True,
                user=user,
            )
            return self.get_run(run_id)

        if action == "OVERRIDE_PATCH":
            patch_content = req.patch_content or ""
            guard = validate_override_patch(patch_content)
            if not guard.valid or guard.cmake_decision is None:
                raise HTTPException(
                    status_code=422,
                    detail="；".join(guard.errors) or "人工覆盖补丁未通过门禁校验",
                )

            cmake_decision = guard.cmake_decision
            async with self._get_lock(run_id):
                with self.session_factory() as db:
                    run_orm = db.get(PipelineRunORM, run_id)
                    if run_orm is None:
                        raise HTTPException(status_code=404, detail=f"流水线 {run_id} 不存在")
                    stages_state = copy.deepcopy(run_orm.stages_state_json or {})
                    fix_meta = stages_state["build_and_fix"]
                    attempt_num = max(1, int(fix_meta.get("currentAttempt", 1)))
                    ticket_id = run_orm.ticket_id
                    base_branch = run_orm.base_branch
                    build_mode = run_orm.build_mode

                verify = await asyncio.to_thread(
                    self.adapters.sandbox.build_and_verify_patch,
                    run_id=run_id,
                    ticket_id=ticket_id,
                    base_branch=base_branch,
                    build_mode=build_mode,
                    attempt=attempt_num,
                    patch_content=patch_content,
                    cmake_decision=cmake_decision,
                )
                self._persist_patch_artifact(
                    run_id, "build_and_fix", attempt_num, verify.patch_content
                )

                with self.session_factory() as db:
                    run_orm = db.get(PipelineRunORM, run_id)
                    assert run_orm is not None
                    now_str = _now_datetime()

                    att = (
                        db.query(StageAttemptORM)
                        .filter(
                            StageAttemptORM.run_id == run_id,
                            StageAttemptORM.stage_key == "build_and_fix",
                            StageAttemptORM.attempt == attempt_num,
                        )
                        .first()
                    )
                    if att is not None:
                        att.patch_content = verify.patch_content
                        logs = list(att.logs_json or [])
                        logs.append(
                            _make_log(
                                "HUMAN",
                                f"[override] {user.name} 提交人工覆盖 Patch ({len(cmake_decision.changed_files)} 个文件)",
                            )
                        )
                        logs.extend(_to_log_dicts(verify.logs))
                        att.logs_json = logs
                        att.judge_json = verify.judge.model_dump(by_alias=True)

                    run_orm.updated_at = now_str
                    db.add(
                        HumanActionORM(
                            id=f"act-{uuid.uuid4().hex[:10]}",
                            run_id=run_id,
                            stage_key="build_and_fix",
                            attempt=attempt_num,
                            operator_id=user.id,
                            operator_name=user.name,
                            operator_role=user.role,
                            action_type="OVERRIDE_PATCH",
                            comment=req.comment
                            or f"人工覆盖 Patch（{'触发 CMake' if cmake_decision.need_cmake else '纯增量 make'}）",
                            created_at=now_str,
                        )
                    )
                    db.commit()
                    schema = self.load_run_schema(db, run_id)
                    assert schema is not None

            self._emit_run(schema)
            return schema

        raise HTTPException(status_code=400, detail=f"不支持的动作类型: {action}")

    async def fast_forward_jenkins(
        self,
        run_id: str,
        *,
        force_clean: bool = False,
        user: AuthUserSchema | None = None,
    ) -> PipelineRunSchema:
        next_stage: StageKey | None = None
        async with self._get_lock(run_id):
            with self.session_factory() as db:
                run_orm = db.get(PipelineRunORM, run_id)
                if run_orm is None:
                    raise HTTPException(status_code=404, detail=f"流水线 {run_id} 不存在")
                stages_state = copy.deepcopy(run_orm.stages_state_json or {})
                ci_meta = stages_state["jenkins_full_ci"]
                attempt_num = max(1, int(ci_meta.get("currentAttempt", 1)))
                now_str = _now_datetime()

                att = (
                    db.query(StageAttemptORM)
                    .filter(
                        StageAttemptORM.run_id == run_id,
                        StageAttemptORM.stage_key == "jenkins_full_ci",
                        StageAttemptORM.attempt == attempt_num,
                    )
                    .first()
                )
                if att is None:
                    raise HTTPException(status_code=409, detail="Jenkins 阶段尚未启动")

                diff_cases = self.adapters.jenkins.fetch_diff_cases(
                    scenario=run_orm.scenario,  # type: ignore[arg-type]
                    attempt=attempt_num,
                    force_clean=force_clean,
                )
                has_regression = any(c.verdict == "CODE_REGRESSION" for c in diff_cases)
                triage_logs, judge = self.adapters.fastgpt.triage_ci_diffs(
                    diff_cases=diff_cases,
                    has_regression=has_regression,
                )

                logs = list(att.logs_json or [])
                logs.extend(_to_log_dicts(triage_logs))
                att.logs_json = logs

                if att.jenkins_info_json:
                    j_info = dict(att.jenkins_info_json)
                    j_info["elapsedMinutes"] = 360
                    j_info["nextPollInMinutes"] = 0
                    j_info["externalState"] = (
                        "COMPLETED_DIFFS" if has_regression else "COMPLETED_CLEAN"
                    )
                    j_info["diffCases"] = [c.model_dump(by_alias=True) for c in diff_cases]
                    att.jenkins_info_json = j_info

                att.judge_json = judge.model_dump(by_alias=True)

                if has_regression or ci_meta.get("gateMode") == "MANUAL":
                    att.status = "WAITING_HUMAN"
                    ci_meta["status"] = "WAITING_HUMAN"
                    run_orm.status = "WAITING_HUMAN"
                else:
                    att.status = "PASSED"
                    att.finished_at = now_str
                    ci_meta["status"] = "PASSED"
                    next_stage = self._get_next_stage(run_orm, "jenkins_full_ci")

                stages_state["jenkins_full_ci"] = ci_meta
                run_orm.stages_state_json = stages_state
                run_orm.updated_at = now_str
                db.commit()
                schema = self.load_run_schema(db, run_id)
                assert schema is not None

        self._emit_run(schema)
        if next_stage is not None:
            await self._schedule_stage(run_id, next_stage, force_success=True, user=user)
            return self.get_run(run_id)
        return schema

    async def simulate_mr_merged(
        self,
        run_id: str,
        user: AuthUserSchema | None = None,
    ) -> PipelineRunSchema:
        next_stage: StageKey | None = None
        async with self._get_lock(run_id):
            with self.session_factory() as db:
                run_orm = db.get(PipelineRunORM, run_id)
                if run_orm is None:
                    raise HTTPException(status_code=404, detail=f"流水线 {run_id} 不存在")
                stages_state = copy.deepcopy(run_orm.stages_state_json or {})
                now_str = _now_datetime()

                mr_att = (
                    db.query(StageAttemptORM)
                    .filter(
                        StageAttemptORM.run_id == run_id,
                        StageAttemptORM.stage_key == "create_mr",
                    )
                    .order_by(desc(StageAttemptORM.attempt))
                    .first()
                )
                if mr_att is not None and mr_att.mr_info_json:
                    mr_info = dict(mr_att.mr_info_json)
                    mr_info["merged"] = True
                    mr_att.mr_info_json = mr_info

                fix_att = (
                    db.query(StageAttemptORM)
                    .filter(
                        StageAttemptORM.run_id == run_id,
                        StageAttemptORM.stage_key == "build_and_fix",
                    )
                    .order_by(desc(StageAttemptORM.attempt))
                    .first()
                )
                patch_content = fix_att.patch_content if fix_att is not None else None
                ingest_logs, judge = self.adapters.fastgpt.ingest_post_merge_kb(
                    run_id=run_id,
                    ticket_id=run_orm.ticket_id,
                    patch_content=patch_content,
                )

                sync_att = (
                    db.query(StageAttemptORM)
                    .filter(
                        StageAttemptORM.run_id == run_id,
                        StageAttemptORM.stage_key == "post_merge_sync",
                    )
                    .order_by(desc(StageAttemptORM.attempt))
                    .first()
                )
                if sync_att is None:
                    sync_att = StageAttemptORM(
                        run_id=run_id,
                        stage_key="post_merge_sync",
                        attempt=1,
                        status="PASSED",
                        started_at=now_str,
                        finished_at=now_str,
                        runner_node="node-ctrl-01",
                        logs_json=_to_log_dicts(ingest_logs),
                        judge_json=judge.model_dump(by_alias=True),
                    )
                    db.add(sync_att)
                    stages_state["post_merge_sync"]["currentAttempt"] = 1
                else:
                    logs = list(sync_att.logs_json or [])
                    logs.extend(_to_log_dicts(ingest_logs))
                    sync_att.logs_json = logs
                    sync_att.status = "PASSED"
                    sync_att.finished_at = now_str
                    sync_att.judge_json = judge.model_dump(by_alias=True)

                stages_state["post_merge_sync"]["status"] = "PASSED"
                next_stage = self._get_next_stage(run_orm, "post_merge_sync")
                if next_stage is None:
                    run_orm.status = "COMPLETED"
                run_orm.stages_state_json = stages_state
                run_orm.updated_at = now_str
                db.commit()
                schema = self.load_run_schema(db, run_id)
                assert schema is not None

        self._emit_run(schema)
        if next_stage is not None:
            await self._schedule_stage(run_id, next_stage, force_success=True, user=user)
            return self.get_run(run_id)
        return schema
