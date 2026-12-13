"""Production GitAdapter & JenkinsAdapter skeletons (GitHub-style REST + Jenkins 6h API)."""

from __future__ import annotations

from ...schemas import DemoScenario, JenkinsDiffCase, JenkinsStatusInfo, MrInfo
from ..interfaces import LogSpec, UserContext


class ProdGitAdapter:
    """
    Phase 4 intranet integration:
    - Standard HTTP JSON REST client (no heavy SDK dependency)
    - Env: INTERNAL_GIT_API_BASE, INTERNAL_GIT_PAT, INTERNAL_GIT_USER
    """

    def push_branch(
        self,
        *,
        fork_repo_url: str,
        branch: str,
        patch_content: str | None,
        user_context: UserContext | None = None,
    ) -> list[LogSpec]:
        raise NotImplementedError(
            "Configure intranet prod adapter in Phase 4: ProdGitAdapter.push_branch "
            "(env: INTERNAL_GIT_PAT, INTERNAL_GIT_USER)"
        )

    def create_draft_mr(
        self,
        *,
        repo_key: str,
        repo_url: str,
        fork_repo_url: str,
        base_branch: str,
        fork_branch: str,
        ticket_id: str,
        title: str,
        t_version: str,
        deployment_topology: str,
        user_context: UserContext | None = None,
    ) -> tuple[list[LogSpec], MrInfo]:
        raise NotImplementedError(
            "Configure intranet prod adapter in Phase 4: ProdGitAdapter.create_draft_mr "
            "(env: INTERNAL_GIT_API_BASE, INTERNAL_GIT_PAT)"
        )


class ProdJenkinsAdapter:
    """
    Phase 4 intranet integration:
    - Env: JENKINS_BASE_URL, JENKINS_USER, JENKINS_API_TOKEN, JENKINS_JOB_NAME
    """

    def trigger_full_ci(
        self,
        *,
        repo_url: str,
        branch: str,
        baseline_branch: str,
        ticket_id: str,
        attempt: int,
    ) -> tuple[list[LogSpec], JenkinsStatusInfo]:
        raise NotImplementedError(
            "Configure intranet prod adapter in Phase 4: ProdJenkinsAdapter.trigger_full_ci "
            "(env: JENKINS_BASE_URL, JENKINS_API_TOKEN, JENKINS_JOB_NAME)"
        )

    def poll_ci_status(self, *, jenkins_info: JenkinsStatusInfo) -> JenkinsStatusInfo:
        raise NotImplementedError(
            "Configure intranet prod adapter in Phase 4: ProdJenkinsAdapter.poll_ci_status"
        )

    def fetch_diff_cases(
        self,
        *,
        scenario: DemoScenario,
        attempt: int,
        force_clean: bool = False,
    ) -> list[JenkinsDiffCase]:
        raise NotImplementedError(
            "Configure intranet prod adapter in Phase 4: ProdJenkinsAdapter.fetch_diff_cases"
        )
