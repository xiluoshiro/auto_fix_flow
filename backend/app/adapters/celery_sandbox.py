"""Celery + Valkey dispatch SandboxAdapter for elastic remote execution nodes."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

from celery import Celery

from ..config import Settings
from ..schemas import (
    CMakeDecision,
    DemoScenario,
    GdbSnapshot,
    JudgeResult,
    TargetedCheckCase,
)
from .interfaces import BuildVerifyResult, LogSpec, ReproResult, TargetedCheckResult


def _to_log_specs(raw_logs: list[dict[str, Any]]) -> list[LogSpec]:
    return [LogSpec(str(item.get("level", "INFO")), str(item.get("text", ""))) for item in raw_logs]


class CelerySandboxAdapter:
    """Dispatches repro/build/targeted_check tasks to elastic Valkey-backed worker nodes."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.celery = Celery(
            "autofixflow_client",
            broker=settings.celery_broker_url,
            backend=settings.celery_result_backend,
        )
        self.celery.conf.update(
            task_serializer="json",
            result_serializer="json",
            accept_content=["json"],
            task_always_eager=settings.celery_always_eager,
            task_eager_propagates=True,
            task_routes={
                "autofix.repro_t_version": {"queue": "t_repro"},
                "autofix.build_and_verify": {"queue": "cpp_build"},
                "autofix.targeted_check": {"queue": "cpp_build"},
            },
        )
        if settings.celery_always_eager:
            self._register_eager_worker_tasks()

    def _register_eager_worker_tasks(self) -> None:
        repo_root = str(Path(__file__).resolve().parents[3])
        if repo_root not in sys.path:
            sys.path.insert(0, repo_root)

        from worker.app.executors import (
            execute_build_and_verify,
            execute_t_version_repro,
            execute_targeted_check,
        )

        @self.celery.task(name="autofix.repro_t_version")
        def _eager_repro(**payload: Any) -> dict[str, Any]:
            return execute_t_version_repro(payload)

        @self.celery.task(name="autofix.build_and_verify")
        def _eager_build(**payload: Any) -> dict[str, Any]:
            return execute_build_and_verify(payload)

        @self.celery.task(name="autofix.targeted_check")
        def _eager_check(**payload: Any) -> dict[str, Any]:
            return execute_targeted_check(payload)

    def _dispatch(self, task_name: str, queue: str, kwargs: dict[str, Any]) -> dict[str, Any]:
        if self.settings.celery_always_eager and task_name in self.celery.tasks:
            async_result = self.celery.tasks[task_name].apply_async(kwargs=kwargs, queue=queue)
        else:
            async_result = self.celery.send_task(task_name, kwargs=kwargs, queue=queue)
        return async_result.get(timeout=self.settings.celery_task_timeout_sec)

    def run_t_version_repro(
        self,
        *,
        run_id: str,
        ticket_id: str,
        t_version: str,
        deployment_topology: str,
        description: str,
        scenario: DemoScenario,
    ) -> ReproResult:
        res = self._dispatch(
            "autofix.repro_t_version",
            "t_repro",
            {
                "run_id": run_id,
                "ticket_id": ticket_id,
                "t_version": t_version,
                "deployment_topology": deployment_topology,
                "description": description,
                "scenario": scenario,
            },
        )
        return ReproResult(
            logs=_to_log_specs(res.get("logs", [])),
            gdb_snapshot=GdbSnapshot.model_validate(res["gdbSnapshot"]),
            runner_node=str(res.get("runnerNode", "node-worker")),
        )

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
    ) -> BuildVerifyResult:
        res = self._dispatch(
            "autofix.build_and_verify",
            "cpp_build",
            {
                "run_id": run_id,
                "ticket_id": ticket_id,
                "base_branch": base_branch,
                "build_mode": build_mode,
                "attempt": attempt,
                "patch_content": patch_content,
                "cmake_decision": cmake_decision.model_dump(by_alias=True)
                if cmake_decision is not None
                else None,
                "human_feedback": human_feedback,
            },
        )
        return BuildVerifyResult(
            logs=_to_log_specs(res.get("logs", [])),
            patch_content=str(res.get("patchContent", patch_content)),
            judge=JudgeResult.model_validate(res["judge"]),
            exit_code=int(res.get("exitCode", 0)),
            runner_node=str(res.get("runnerNode", "node-worker")),
        )

    def run_targeted_check(
        self,
        *,
        run_id: str,
        deployment_topology: str,
        build_mode: str,
        description: str,
    ) -> TargetedCheckResult:
        res = self._dispatch(
            "autofix.targeted_check",
            "cpp_build",
            {
                "run_id": run_id,
                "deployment_topology": deployment_topology,
                "build_mode": build_mode,
                "description": description,
            },
        )
        cases = [TargetedCheckCase.model_validate(c) for c in res.get("cases", [])]
        return TargetedCheckResult(
            logs=_to_log_specs(res.get("logs", [])),
            command=str(res.get("command", "make check")),
            cases=cases,
            runner_node=str(res.get("runnerNode", "node-worker")),
        )
