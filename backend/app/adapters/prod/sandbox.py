"""Production SandboxAdapter skeleton (to be implemented in Phase 4 inside intranet)."""

from __future__ import annotations

from ...schemas import CMakeDecision, DemoScenario
from ..interfaces import BuildVerifyResult, ReproResult, TargetedCheckResult


class ProdSandboxAdapter:
    """
    Phase 4 intranet integration:
    - T_REPRO_TOOL_CMD / T_REPRO_IMAGE_REGISTRY: 3-min T-version container deployment & gdb-cli snapshot
    - RUNNER_BROKER_URL (Valkey/Celery): dispatch C++ incremental build & verify container
    - TARGETED_CHECK_SCRIPT: rg/topology mapping + `make ***check` runner
    """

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
        raise NotImplementedError(
            "Configure intranet prod adapter in Phase 4: ProdSandboxAdapter.run_t_version_repro "
            "(env: T_REPRO_TOOL_CMD, GDB_CLI_PROXY_URL)"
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
        raise NotImplementedError(
            "Configure intranet prod adapter in Phase 4: ProdSandboxAdapter.build_and_verify_patch "
            "(env: CPP_BUILD_IMAGE, CCACHE_VOLUME, RUNNER_QUEUE)"
        )

    def run_targeted_check(
        self,
        *,
        run_id: str,
        deployment_topology: str,
        build_mode: str,
        description: str,
    ) -> TargetedCheckResult:
        raise NotImplementedError(
            "Configure intranet prod adapter in Phase 4: ProdSandboxAdapter.run_targeted_check "
            "(env: TARGETED_CHECK_SCRIPT)"
        )
