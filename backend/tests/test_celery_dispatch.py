"""Tests for CelerySandboxAdapter eager dispatch and worker HeartbeatReporter."""

from __future__ import annotations

import sys
import time
from pathlib import Path

from fastapi.testclient import TestClient

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from app.adapters.celery_sandbox import CelerySandboxAdapter  # noqa: E402
from app.adapters.mock.patches import SAMPLE_FIX_PATCH_SESSION  # noqa: E402
from app.config import Settings  # noqa: E402
from app.core.cmake_detector import detect_cmake_requirement  # noqa: E402
from app.main import create_app  # noqa: E402
from worker.app.config import WorkerSettings  # noqa: E402
from worker.app.heartbeat import HeartbeatReporter  # noqa: E402


def test_celery_sandbox_eager_dispatch_executes_worker_tasks():
    settings = Settings(
        sandbox_dispatch_mode="celery",
        celery_broker_url="memory://",
        celery_result_backend="cache+memory://",
        celery_always_eager=True,
    )
    adapter = CelerySandboxAdapter(settings)

    repro = adapter.run_t_version_repro(
        run_id="RUN-TEST-CELERY",
        ticket_id="BUG-9901",
        t_version="508.0.T1.B300",
        deployment_topology="distributed",
        description="SIGSEGV in evictExpired",
        scenario="A_SMOOTH",
    )
    assert repro.gdb_snapshot.signal == "SIGSEGV"
    assert repro.runner_node

    decision = detect_cmake_requirement(SAMPLE_FIX_PATCH_SESSION, is_cold_build=False)
    build_res = adapter.build_and_verify_patch(
        run_id="RUN-TEST-CELERY",
        ticket_id="BUG-9901",
        base_branch="dev_storage",
        build_mode="release",
        attempt=2,
        patch_content=SAMPLE_FIX_PATCH_SESSION,
        cmake_decision=decision,
    )
    assert build_res.exit_code == 0
    assert any("跳过 cmake" in log.text for log in build_res.logs)

    chk = adapter.run_targeted_check(
        run_id="RUN-TEST-CELERY",
        deployment_topology="distributed",
        build_mode="release",
        description="SIGSEGV in evictExpired",
    )
    assert "make storage_unit_check" in chk.command
    assert len(chk.cases) == 2


def test_e2e_run_with_celery_eager_sandbox(tmp_path: Path):
    db_file = tmp_path / "celery_e2e.db"
    settings = Settings(
        database_url=f"sqlite:///{db_file.as_posix()}",
        adapter_mode="mock",
        sandbox_dispatch_mode="celery",
        celery_broker_url="memory://",
        celery_result_backend="cache+memory://",
        celery_always_eager=True,
        artifact_dir=str(tmp_path / "artifacts"),
        mock_step_delay_ms=10,
        seed_demo_data=False,
        runner_token="secret-runner-tok",
    )
    app = create_app(settings)
    with TestClient(app) as tc:
        res = tc.post(
            "/api/v1/runs",
            json={
                "ticketId": "BUG-CEL-1",
                "title": "Celery dispatch smoke",
                "assignee": "张工",
                "baseBranch": "dev_storage",
                "tVersion": "508.0.T1.B300",
                "deploymentTopology": "distributed",
                "buildMode": "release",
                "description": "Crash on sweep",
                "scenario": "A_SMOOTH",
                "showExtensionStages": False,
                "stageGates": {
                    "intake": "AUTO",
                    "reproduce_t_version": "AUTO",
                    "build_and_fix": "AUTO",
                    "targeted_check": "AUTO",
                    "jenkins_full_ci": "MANUAL",
                    "create_mr": "MANUAL",
                    "post_merge_sync": "AUTO",
                    "ai_code_review": "AUTO",
                    "ticket_auto_fill": "MANUAL",
                },
            },
        )
        assert res.status_code == 201
        run_id = res.json()["id"]

        deadline = time.monotonic() + 5.0
        latest = {}
        while time.monotonic() < deadline:
            latest = tc.get(f"/api/v1/runs/{run_id}").json()
            if latest["currentStage"] == "jenkins_full_ci" and latest["stages"]["targeted_check"]["status"] == "PASSED":
                break
            time.sleep(0.05)

        assert latest["stages"]["reproduce_t_version"]["status"] == "PASSED"
        assert latest["stages"]["build_and_fix"]["status"] == "PASSED"
        assert latest["stages"]["targeted_check"]["status"] == "PASSED"


def test_worker_heartbeat_reporter_registers_node_and_enforces_token(client: TestClient):
    bad_reporter = HeartbeatReporter(
        WorkerSettings(
            runner_token="wrong-token",
            node_id="node-build-04",
            hostname="builder-xeon-04.internal",
        )
    )
    bad_res = bad_reporter.send_once(client=client)
    assert bad_res.status_code == 401

    good_reporter = HeartbeatReporter(
        WorkerSettings(
            runner_token="test-runner-secret",
            node_id="node-build-04",
            hostname="builder-xeon-04.internal",
            make_jobs_cap=4,
            max_concurrency=1,
        )
    )
    ok_res = good_reporter.send_once(client=client)
    assert ok_res.status_code == 200
    assert ok_res.json()["nodeId"] == "node-build-04"

    nodes_res = client.get("/api/v1/nodes")
    assert nodes_res.status_code == 200
    node_ids = [n["nodeId"] for n in nodes_res.json()]
    assert "node-build-04" in node_ids
