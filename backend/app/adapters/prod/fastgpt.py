"""Production FastGPTAdapter & NotifierAdapter skeletons (standard HTTP REST JSON)."""

from __future__ import annotations

from ...schemas import JenkinsDiffCase, JudgeResult, StageKey
from ..interfaces import LogSpec


class ProdFastGPTAdapter:
    """
    Phase 4 intranet integration:
    - Env: FASTGPT_BASE_URL, FASTGPT_KEY_INTAKE, FASTGPT_KEY_CI_TRIAGE, FASTGPT_KEY_KB_INGEST
    """

    def analyze_intake(
        self,
        *,
        ticket_id: str,
        t_version: str,
        base_branch: str,
        deployment_topology: str,
        build_mode: str,
        description: str,
    ) -> tuple[list[LogSpec], JudgeResult]:
        raise NotImplementedError(
            "Configure intranet prod adapter in Phase 4: ProdFastGPTAdapter.analyze_intake "
            "(env: FASTGPT_BASE_URL, FASTGPT_KEY_INTAKE)"
        )

    def triage_ci_diffs(
        self,
        *,
        diff_cases: list[JenkinsDiffCase],
        has_regression: bool,
    ) -> tuple[list[LogSpec], JudgeResult]:
        raise NotImplementedError(
            "Configure intranet prod adapter in Phase 4: ProdFastGPTAdapter.triage_ci_diffs "
            "(env: FASTGPT_BASE_URL, FASTGPT_KEY_CI_TRIAGE)"
        )

    def ingest_post_merge_kb(
        self,
        *,
        run_id: str,
        ticket_id: str,
        patch_content: str | None,
    ) -> tuple[list[LogSpec], JudgeResult]:
        raise NotImplementedError(
            "Configure intranet prod adapter in Phase 4: ProdFastGPTAdapter.ingest_post_merge_kb "
            "(env: FASTGPT_BASE_URL, FASTGPT_KEY_KB_INGEST)"
        )


class ProdNotifierAdapter:
    """
    Phase 4 intranet IM Bot notification adapter:
    - Env: IM_BOT_WEBHOOK_URL, IM_BOT_TOKEN
    """

    def notify_waiting_human(
        self,
        *,
        run_id: str,
        ticket_id: str,
        stage_key: StageKey,
        attempt: int,
    ) -> None:
        return None

    def notify_stage_auto_passed(
        self,
        *,
        run_id: str,
        ticket_id: str,
        stage_key: StageKey,
        attempt: int,
    ) -> None:
        return None

    def notify_run_finished(
        self,
        *,
        run_id: str,
        ticket_id: str,
        status: str,
        mr_url: str | None = None,
    ) -> None:
        return None
