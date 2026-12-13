"""FastAPI REST & SSE route definitions matching contracts/openapi.yaml."""

from __future__ import annotations

import asyncio
import json

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import text

from ..config import Settings
from ..core.orchestrator import PipelineOrchestrator
from ..schemas import (
    AuthUserSchema,
    CreateRunPayload,
    FastForwardJenkinsRequest,
    GlobalPipelinePolicySchema,
    HumanActionRequest,
    NodeHeartbeatRequest,
    PipelineRunSchema,
    RunnerNodeSchema,
    StageKey,
    ToggleExtensionsRequest,
    ToggleGateRequest,
    UpdateNodeRequest,
    WebhookFormPayload,
)
from .deps import get_current_user, get_orchestrator, get_settings, require_admin, require_reviewer

router = APIRouter()


@router.get("/healthz")
def healthz(request: Request, settings: Settings = Depends(get_settings)) -> dict[str, object]:
    db_ok = True
    try:
        with request.app.state.engine.connect() as conn:
            conn.execute(text("SELECT 1"))
    except Exception:
        db_ok = False
    return {
        "status": "ok" if db_ok else "degraded",
        "adapterMode": settings.adapter_mode,
        "dbConnected": db_ok,
    }


@router.get("/api/v1/auth/me", response_model=AuthUserSchema, response_model_by_alias=True)
def auth_me(user: AuthUserSchema = Depends(get_current_user)) -> AuthUserSchema:
    return user


@router.get("/api/v1/runs", response_model=list[PipelineRunSchema], response_model_by_alias=True)
def list_runs(
    status: str | None = Query(default=None),
    q: str | None = Query(default=None),
    orchestrator: PipelineOrchestrator = Depends(get_orchestrator),
) -> list[PipelineRunSchema]:
    return orchestrator.list_runs(status=status, q=q)


@router.post(
    "/api/v1/runs",
    status_code=201,
    response_model=PipelineRunSchema,
    response_model_by_alias=True,
)
async def create_run(
    payload: CreateRunPayload,
    user: AuthUserSchema = Depends(require_reviewer),
    orchestrator: PipelineOrchestrator = Depends(get_orchestrator),
) -> PipelineRunSchema:
    return await orchestrator.create_run(payload, user)


@router.get(
    "/api/v1/runs/{run_id}",
    response_model=PipelineRunSchema,
    response_model_by_alias=True,
)
def get_run(
    run_id: str,
    orchestrator: PipelineOrchestrator = Depends(get_orchestrator),
) -> PipelineRunSchema:
    return orchestrator.get_run(run_id)


@router.patch(
    "/api/v1/runs/{run_id}/gates/{stage_key}",
    response_model=PipelineRunSchema,
    response_model_by_alias=True,
)
async def toggle_run_stage_gate(
    run_id: str,
    stage_key: StageKey,
    body: ToggleGateRequest | None = None,
    user: AuthUserSchema = Depends(require_reviewer),
    orchestrator: PipelineOrchestrator = Depends(get_orchestrator),
) -> PipelineRunSchema:
    gate_mode = body.gate_mode if body is not None else None
    return await orchestrator.toggle_gate(run_id, stage_key, gate_mode, user)


@router.patch(
    "/api/v1/runs/{run_id}/extensions",
    response_model=PipelineRunSchema,
    response_model_by_alias=True,
)
async def toggle_run_extensions(
    run_id: str,
    body: ToggleExtensionsRequest,
    _user: AuthUserSchema = Depends(require_reviewer),
    orchestrator: PipelineOrchestrator = Depends(get_orchestrator),
) -> PipelineRunSchema:
    return await orchestrator.toggle_extensions(run_id, body.show_extension_stages)


@router.post(
    "/api/v1/runs/{run_id}/stages/{stage_key}/actions",
    response_model=PipelineRunSchema,
    response_model_by_alias=True,
)
async def perform_human_action(
    run_id: str,
    stage_key: StageKey,
    body: HumanActionRequest,
    user: AuthUserSchema = Depends(require_reviewer),
    orchestrator: PipelineOrchestrator = Depends(get_orchestrator),
) -> PipelineRunSchema:
    return await orchestrator.perform_human_action(run_id, stage_key, body, user)


@router.post(
    "/api/v1/runs/{run_id}/mock/fast-forward-jenkins",
    response_model=PipelineRunSchema,
    response_model_by_alias=True,
)
async def fast_forward_jenkins(
    run_id: str,
    body: FastForwardJenkinsRequest | None = None,
    user: AuthUserSchema = Depends(require_reviewer),
    settings: Settings = Depends(get_settings),
    orchestrator: PipelineOrchestrator = Depends(get_orchestrator),
) -> PipelineRunSchema:
    if not settings.enable_mock_trigger:
        raise HTTPException(status_code=403, detail="当前环境已禁用 Mock 触发操作")
    force_clean = body.force_clean if body is not None else False
    return await orchestrator.fast_forward_jenkins(run_id, force_clean=force_clean, user=user)


@router.post(
    "/api/v1/runs/{run_id}/mock/simulate-mr-merged",
    response_model=PipelineRunSchema,
    response_model_by_alias=True,
)
async def simulate_mr_merged(
    run_id: str,
    user: AuthUserSchema = Depends(require_reviewer),
    settings: Settings = Depends(get_settings),
    orchestrator: PipelineOrchestrator = Depends(get_orchestrator),
) -> PipelineRunSchema:
    if not settings.enable_mock_trigger:
        raise HTTPException(status_code=403, detail="当前环境已禁用 Mock 触发操作")
    return await orchestrator.simulate_mr_merged(run_id, user=user)


@router.get("/api/v1/runs/{run_id}/stream")
async def stream_run_events(
    run_id: str,
    request: Request,
    once: bool = Query(default=False),
    orchestrator: PipelineOrchestrator = Depends(get_orchestrator),
) -> StreamingResponse:
    initial = orchestrator.get_run(run_id)
    initial_payload = json.dumps(initial.model_dump(by_alias=True), ensure_ascii=False)

    async def event_generator():
        yield f"event: snapshot\ndata: {initial_payload}\n\n"
        if once:
            return
        with orchestrator.event_bus.subscribe_run(run_id) as queue:
            while True:
                if await request.is_disconnected():
                    break
                try:
                    evt = await asyncio.wait_for(queue.get(), timeout=15.0)
                    yield evt.format_sse()
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/api/v1/stream")
async def stream_global_events(
    request: Request,
    once: bool = Query(default=False),
    orchestrator: PipelineOrchestrator = Depends(get_orchestrator),
) -> StreamingResponse:
    async def event_generator():
        yield "event: connected\ndata: {\"ok\": true}\n\n"
        if once:
            return
        with orchestrator.event_bus.subscribe_global() as queue:
            while True:
                if await request.is_disconnected():
                    break
                try:
                    evt = await asyncio.wait_for(queue.get(), timeout=15.0)
                    yield evt.format_sse()
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get(
    "/api/v1/policies/global",
    response_model=GlobalPipelinePolicySchema,
    response_model_by_alias=True,
)
def get_global_policy(
    orchestrator: PipelineOrchestrator = Depends(get_orchestrator),
) -> GlobalPipelinePolicySchema:
    return orchestrator.get_global_policy()


@router.put(
    "/api/v1/policies/global",
    response_model=GlobalPipelinePolicySchema,
    response_model_by_alias=True,
)
def update_global_policy(
    body: GlobalPipelinePolicySchema,
    user: AuthUserSchema = Depends(require_admin),
    orchestrator: PipelineOrchestrator = Depends(get_orchestrator),
) -> GlobalPipelinePolicySchema:
    return orchestrator.update_global_policy(body, user)


@router.get("/api/v1/nodes", response_model=list[RunnerNodeSchema], response_model_by_alias=True)
def list_nodes(
    orchestrator: PipelineOrchestrator = Depends(get_orchestrator),
) -> list[RunnerNodeSchema]:
    return orchestrator.list_nodes()


@router.patch(
    "/api/v1/nodes/{node_id}",
    response_model=RunnerNodeSchema,
    response_model_by_alias=True,
)
def update_node(
    node_id: str,
    body: UpdateNodeRequest,
    _user: AuthUserSchema = Depends(require_admin),
    orchestrator: PipelineOrchestrator = Depends(get_orchestrator),
) -> RunnerNodeSchema:
    return orchestrator.update_node(node_id, body)


@router.post(
    "/api/v1/nodes/heartbeat",
    response_model=RunnerNodeSchema,
    response_model_by_alias=True,
)
def node_heartbeat(
    body: NodeHeartbeatRequest,
    request: Request,
    settings: Settings = Depends(get_settings),
    orchestrator: PipelineOrchestrator = Depends(get_orchestrator),
) -> RunnerNodeSchema:
    if settings.runner_token:
        provided = request.headers.get("X-Runner-Token") or ""
        if provided != settings.runner_token:
            raise HTTPException(status_code=401, detail="Invalid X-Runner-Token")
    return orchestrator.upsert_node_heartbeat(body)


@router.post(
    "/api/v1/webhooks/form",
    status_code=201,
    response_model=PipelineRunSchema,
    response_model_by_alias=True,
)
async def intake_webhook_form(
    body: WebhookFormPayload,
    request: Request,
    settings: Settings = Depends(get_settings),
    orchestrator: PipelineOrchestrator = Depends(get_orchestrator),
) -> PipelineRunSchema:
    if settings.webhook_token:
        provided = request.headers.get("X-Webhook-Token") or ""
        if provided != settings.webhook_token:
            raise HTTPException(status_code=401, detail="Invalid X-Webhook-Token")
    return await orchestrator.create_run_from_webhook(body)
