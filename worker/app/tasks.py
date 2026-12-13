"""Celery task definitions executed by elastic runner nodes."""

from __future__ import annotations

from typing import Any

from .celery_app import celery_app
from .executors import (
    execute_build_and_verify,
    execute_t_version_repro,
    execute_targeted_check,
)
from .heartbeat import ACTIVE_TASK_COUNTER


@celery_app.task(name="autofix.repro_t_version")
def task_repro_t_version(**payload: Any) -> dict[str, Any]:
    ACTIVE_TASK_COUNTER.increment()
    try:
        return execute_t_version_repro(payload)
    finally:
        ACTIVE_TASK_COUNTER.decrement()


@celery_app.task(name="autofix.build_and_verify")
def task_build_and_verify(**payload: Any) -> dict[str, Any]:
    ACTIVE_TASK_COUNTER.increment()
    try:
        return execute_build_and_verify(payload)
    finally:
        ACTIVE_TASK_COUNTER.decrement()


@celery_app.task(name="autofix.targeted_check")
def task_targeted_check(**payload: Any) -> dict[str, Any]:
    ACTIVE_TASK_COUNTER.increment()
    try:
        return execute_targeted_check(payload)
    finally:
        ACTIVE_TASK_COUNTER.decrement()
