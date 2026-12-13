"""Production CodingAgentAdapter skeleton (OpenCode / ClaudeCode hybrid CLI integration)."""

from __future__ import annotations

from ...schemas import DemoScenario
from ..interfaces import CodingAgentPatchResult, UserContext


class ProdCodingAgentAdapter:
    """
    Phase 3/4 integration:
    - Phase 3: bind local `opencode` CLI in headless mode with `user_context` reservation.
    - Phase 4: bind intranet OpenCode/ClaudeCode hybrid CLI + containerized gdb-cli proxy.
    """

    def generate_fix_patch(
        self,
        *,
        run_id: str,
        ticket_id: str,
        description: str,
        scenario: DemoScenario,
        attempt: int,
        human_feedback: str | None = None,
        force_success: bool = False,
        user_context: UserContext | None = None,
    ) -> CodingAgentPatchResult:
        raise NotImplementedError(
            "Configure intranet/local OpenCode adapter in Phase 3/4: "
            "ProdCodingAgentAdapter.generate_fix_patch (env: OPENCODE_BIN, OPENCODE_MODEL)"
        )
