"""Celery application configuration and worker heartbeat lifecycle signals."""

from __future__ import annotations

from celery import Celery
from celery.signals import worker_ready, worker_shutdown

from .config import WorkerSettings
from .heartbeat import HeartbeatReporter

worker_settings = WorkerSettings.from_env()

celery_app = Celery(
    "autofixflow_worker",
    broker=worker_settings.broker_url,
    backend=worker_settings.result_backend,
    include=["app.tasks"],
)

celery_app.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    timezone="UTC",
    enable_utc=True,
    worker_prefetch_multiplier=1,
    task_acks_late=True,
    task_routes={
        "autofix.repro_t_version": {"queue": "t_repro"},
        "autofix.build_and_verify": {"queue": "cpp_build"},
        "autofix.targeted_check": {"queue": "cpp_build"},
    },
)

_reporter = HeartbeatReporter(worker_settings)


@worker_ready.connect
def _on_worker_ready(**_kwargs: object) -> None:
    _reporter.start()


@worker_shutdown.connect
def _on_worker_shutdown(**_kwargs: object) -> None:
    _reporter.stop()
