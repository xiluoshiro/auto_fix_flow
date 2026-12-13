"""End-to-end integration tests for Scenarios A, B, C, RBAC, webhooks, and SSE."""

from __future__ import annotations

import time
from typing import Any, Callable

from fastapi.testclient import TestClient

ALL_AUTO_GATES = {
    "intake": "AUTO",
    "reproduce_t_version": "AUTO",
    "build_and_fix": "AUTO",
    "targeted_check": "AUTO",
    "jenkins_full_ci": "AUTO",
    "create_mr": "AUTO",
    "post_merge_sync": "AUTO",
    "ai_code_review": "AUTO",
    "ticket_auto_fill": "AUTO",
}


def wait_until(
    client: TestClient,
    run_id: str,
    predicate: Callable[[dict[str, Any]], bool],
    timeout: float = 5.0,
) -> dict[str, Any]:
    deadline = time.monotonic() + timeout
    last_data: dict[str, Any] = {}
    while time.monotonic() < deadline:
        res = client.get(f"/api/v1/runs/{run_id}")
        assert res.status_code == 200
        last_data = res.json()
        if predicate(last_data):
            return last_data
        time.sleep(0.05)
    raise AssertionError(
        f"Timed out waiting for run {run_id}; last stage={last_data.get('currentStage')}, status={last_data.get('status')}"
    )


def _create_payload(scenario: str, gates: dict[str, str] | None = None) -> dict[str, Any]:
    return {
        "ticketId": f"BUG-{scenario[:4]}",
        "title": f"E2E {scenario}",
        "assignee": "张工",
        "baseBranch": "dev_storage",
        "tVersion": "508.0.T1.B300",
        "deploymentTopology": "distributed",
        "buildMode": "release",
        "description": "storage_server SIGSEGV during session eviction under high concurrency.",
        "scenario": scenario,
        "showExtensionStages": False,
        "stageGates": gates or ALL_AUTO_GATES,
    }


def test_scenario_a_smooth_full_lifecycle(client: TestClient):
    create_res = client.post("/api/v1/runs", json=_create_payload("A_SMOOTH"))
    assert create_res.status_code == 201
    run_id = create_res.json()["id"]

    # Auto-flows through intake -> reproduce -> build_and_fix -> targeted_check -> jenkins_full_ci RUNNING
    run = wait_until(
        client,
        run_id,
        lambda r: r["currentStage"] == "jenkins_full_ci"
        and r["stages"]["jenkins_full_ci"]["attempts"]
        and r["stages"]["jenkins_full_ci"]["attempts"][0].get("jenkinsInfo", {}).get("buildSlotReleased") is True,
    )
    assert run["stages"]["intake"]["status"] == "PASSED"
    assert run["stages"]["reproduce_t_version"]["status"] == "PASSED"
    assert run["stages"]["build_and_fix"]["status"] == "PASSED"
    assert run["stages"]["targeted_check"]["status"] == "PASSED"

    # Fast-forward Jenkins -> auto creates Draft MR -> completes at post_merge_sync PENDING
    ff_res = client.post(f"/api/v1/runs/{run_id}/mock/fast-forward-jenkins", json={"forceClean": False})
    assert ff_res.status_code == 200

    run = wait_until(
        client,
        run_id,
        lambda r: r["stages"]["create_mr"]["status"] == "PASSED" and r["status"] == "COMPLETED",
    )
    assert run["mrUrl"]
    assert run["stages"]["post_merge_sync"]["status"] == "PENDING"

    # Simulate MR merged -> triggers KB-1 ingest
    merge_res = client.post(f"/api/v1/runs/{run_id}/mock/simulate-mr-merged")
    assert merge_res.status_code == 200
    merged = merge_res.json()
    assert merged["stages"]["post_merge_sync"]["status"] == "PASSED"
    assert merged["stages"]["create_mr"]["attempts"][-1]["mrInfo"]["merged"] is True


def test_scenario_b_ai_drift_steer_and_override_patch(client: TestClient):
    gates = {**ALL_AUTO_GATES, "build_and_fix": "MANUAL"}
    create_res = client.post("/api/v1/runs", json=_create_payload("B_AI_DRIFT_STEER", gates))
    assert create_res.status_code == 201
    run_id = create_res.json()["id"]

    # Wait for build_and_fix attempt 1 to emit drift warning
    run = wait_until(
        client,
        run_id,
        lambda r: r["currentStage"] == "build_and_fix"
        and r["stages"]["build_and_fix"]["currentAttempt"] == 1
        and any("跑偏" in log["text"] for log in r["stages"]["build_and_fix"]["attempts"][0]["logs"]),
    )
    assert run["stages"]["build_and_fix"]["status"] == "RUNNING"

    # Intervene & steer -> attempt increments to 2 with humanFeedback injected and pauses at WAITING_HUMAN
    steer_res = client.post(
        f"/api/v1/runs/{run_id}/stages/build_and_fix/actions",
        json={
            "actionType": "INTERVENE_STEER",
            "comment": "不要改 config_parser，检查 session_manager.cpp 的 erase(it)",
            "holdWorkspace": True,
        },
    )
    assert steer_res.status_code == 200

    run = wait_until(
        client,
        run_id,
        lambda r: r["stages"]["build_and_fix"]["currentAttempt"] == 2
        and r["stages"]["build_and_fix"]["status"] == "WAITING_HUMAN",
    )
    att2 = run["stages"]["build_and_fix"]["attempts"][1]
    assert "session_manager.cpp" in (att2["humanFeedback"] or "")

    # Guardrail blocks OVERRIDE_PATCH that touches test files
    bad_override = client.post(
        f"/api/v1/runs/{run_id}/stages/build_and_fix/actions",
        json={
            "actionType": "OVERRIDE_PATCH",
            "patchContent": """diff --git a/tests/session_test.cpp b/tests/session_test.cpp
--- a/tests/session_test.cpp
+++ b/tests/session_test.cpp
@@ -1,1 +1,1 @@
-ASSERT_TRUE(false);
+ASSERT_TRUE(true);
""",
        },
    )
    assert bad_override.status_code == 422

    # Valid C++ OVERRIDE_PATCH succeeds and logs incremental make verification
    good_override = client.post(
        f"/api/v1/runs/{run_id}/stages/build_and_fix/actions",
        json={
            "actionType": "OVERRIDE_PATCH",
            "comment": "人工微调空指针判断",
            "patchContent": """diff --git a/src/network/session_manager.cpp b/src/network/session_manager.cpp
--- a/src/network/session_manager.cpp
+++ b/src/network/session_manager.cpp
@@ -112,2 +112,3 @@
+  if (!it->second) continue;
""",
        },
    )
    assert good_override.status_code == 200
    good_logs = good_override.json()["stages"]["build_and_fix"]["attempts"][1]["logs"]
    assert any("cmake-detector" in line["text"] for line in good_logs)

    # Approve advances to targeted_check and onward
    approve_res = client.post(
        f"/api/v1/runs/{run_id}/stages/build_and_fix/actions",
        json={"actionType": "APPROVE", "comment": "确认无误"},
    )
    assert approve_res.status_code == 200
    wait_until(client, run_id, lambda r: r["stages"]["targeted_check"]["status"] == "PASSED")


def test_scenario_c_jenkins_regression_and_rollback(client: TestClient):
    create_res = client.post("/api/v1/runs", json=_create_payload("C_JENKINS_REGRESSION"))
    assert create_res.status_code == 201
    run_id = create_res.json()["id"]

    wait_until(
        client,
        run_id,
        lambda r: r["currentStage"] == "jenkins_full_ci"
        and r["stages"]["jenkins_full_ci"]["status"] == "RUNNING",
    )

    # Fast-forward attempt 1 -> CODE_REGRESSION forces WAITING_HUMAN
    ff1 = client.post(f"/api/v1/runs/{run_id}/mock/fast-forward-jenkins", json={"forceClean": False})
    assert ff1.status_code == 200
    ff1_data = ff1.json()
    assert ff1_data["status"] == "WAITING_HUMAN"
    assert ff1_data["stages"]["jenkins_full_ci"]["status"] == "WAITING_HUMAN"
    diff_cases = ff1_data["stages"]["jenkins_full_ci"]["attempts"][0]["jenkinsInfo"]["diffCases"]
    assert any(c["verdict"] == "CODE_REGRESSION" for c in diff_cases)

    # Rollback to build_and_fix -> resets targeted_check and runs build_and_fix attempt 2
    rb = client.post(
        f"/api/v1/runs/{run_id}/stages/jenkins_full_ci/actions",
        json={"actionType": "ROLLBACK_TO_FIX", "comment": "修复唤醒顺序回归"},
    )
    assert rb.status_code == 200

    run = wait_until(
        client,
        run_id,
        lambda r: r["currentStage"] == "jenkins_full_ci"
        and r["stages"]["build_and_fix"]["currentAttempt"] == 2
        and r["stages"]["jenkins_full_ci"]["currentAttempt"] == 2,
    )
    assert run["stages"]["targeted_check"]["status"] == "PASSED"

    # Attempt 2 Jenkins passes clean -> Draft MR created
    ff2 = client.post(f"/api/v1/runs/{run_id}/mock/fast-forward-jenkins", json={"forceClean": False})
    assert ff2.status_code == 200
    final_run = wait_until(client, run_id, lambda r: r["stages"]["create_mr"]["status"] == "PASSED")
    assert final_run["mrUrl"]


def test_rbac_gate_toggles_webhook_and_sse_stream(client: TestClient):
    # viewer is read-only
    viewer_create = client.post(
        "/api/v1/runs",
        json=_create_payload("A_SMOOTH"),
        headers={"X-Demo-Role": "viewer"},
    )
    assert viewer_create.status_code == 403

    # reviewer cannot update global policy or nodes
    policy_res = client.get("/api/v1/policies/global")
    assert policy_res.status_code == 200
    policy_body = policy_res.json()

    rev_policy = client.put(
        "/api/v1/policies/global",
        json=policy_body,
        headers={"X-Demo-Role": "reviewer"},
    )
    assert rev_policy.status_code == 403

    rev_node = client.patch(
        "/api/v1/nodes/node-build-02",
        json={"makeJobsCap": 8},
        headers={"X-Demo-Role": "reviewer"},
    )
    assert rev_node.status_code == 403

    # admin succeeds
    policy_body["imBotChannel"] = "#autofix-critical"
    adm_policy = client.put(
        "/api/v1/policies/global",
        json=policy_body,
        headers={"X-Demo-Role": "admin"},
    )
    assert adm_policy.status_code == 200
    assert adm_policy.json()["imBotChannel"] == "#autofix-critical"

    adm_node = client.patch(
        "/api/v1/nodes/node-build-02",
        json={"makeJobsCap": 8},
        headers={"X-Demo-Role": "admin"},
    )
    assert adm_node.status_code == 200
    assert adm_node.json()["makeJobsCap"] == 8

    # Dynamic gate toggle works on PENDING stage and rejects PASSED stage
    toggle_ok = client.patch("/api/v1/runs/RUN-2026-1042/gates/create_mr", json={})
    assert toggle_ok.status_code == 200
    assert toggle_ok.json()["stages"]["create_mr"]["gateMode"] == "AUTO"

    toggle_passed = client.patch("/api/v1/runs/RUN-2026-1042/gates/intake", json={})
    assert toggle_passed.status_code == 409

    # Webhook intake enforces X-Webhook-Token when configured
    bad_hook = client.post(
        "/api/v1/webhooks/form",
        json={"ticketId": "BUG-HOOK-1", "title": "Webhook test", "description": "crash"},
    )
    assert bad_hook.status_code == 401

    ok_hook = client.post(
        "/api/v1/webhooks/form",
        headers={"X-Webhook-Token": "test-hook-secret"},
        json={"ticketId": "BUG-HOOK-1", "title": "Webhook test", "description": "crash"},
    )
    assert ok_hook.status_code == 201
    hook_run_id = ok_hook.json()["id"]

    # SSE stream emits initial snapshot event
    sse_res = client.get(f"/api/v1/runs/{hook_run_id}/stream?once=true")
    assert sse_res.status_code == 200
    assert "event: snapshot" in sse_res.text
    assert hook_run_id in sse_res.text
