"""Mock GitAdapter (GitHub Fork -> Upstream Draft PR) and JenkinsAdapter (6h outer loop)."""

from __future__ import annotations

from ...schemas import DemoScenario, JenkinsDiffCase, JenkinsStatusInfo, MrInfo
from ..interfaces import LogSpec, UserContext


class MockGitAdapter:
    def push_branch(
        self,
        *,
        fork_repo_url: str,
        branch: str,
        patch_content: str | None,
        user_context: UserContext | None = None,
    ) -> list[LogSpec]:
        return [
            LogSpec("INFO", f"[git] 推送分支 {branch} 至 Fork 仓 ({fork_repo_url})"),
        ]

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
        mr_url = f"https://git.internal.local/upstream/{repo_key}/pull/1290"
        mr_info = MrInfo(
            mr_number="PR #1290",
            title=f"[AutoFix][{ticket_id}] {title}",
            upstream_target=f"upstream:{base_branch}",
            fork_source=f"autofix-bot:{fork_branch}",
            url=mr_url,
            merged=False,
            body_markdown=(
                "### 自动复现与修复摘要\n"
                f"- T 版本: `{t_version}`\n"
                f"- 部署形态: `{deployment_topology}`\n"
                "- 定向测试: `make ***check` 全部通过\n"
                "- Jenkins 全量对比: 基线与 Fork 分支无回归差异"
            ),
        )
        logs = [
            LogSpec("INFO", f"[git] 推送正式分支 {fork_branch} 至 Fork 仓并清理临时分支"),
            LogSpec("INFO", f"[git] 调用 GitHub 风格 API 向 {base_branch} 提交 Draft PR，绝不自动合入"),
        ]
        return logs, mr_info


class MockJenkinsAdapter:
    def trigger_full_ci(
        self,
        *,
        repo_url: str,
        branch: str,
        baseline_branch: str,
        ticket_id: str,
        attempt: int,
    ) -> tuple[list[LogSpec], JenkinsStatusInfo]:
        build_num = 4600 + attempt
        info = JenkinsStatusInfo(
            job_name="Storage-Full-Regression-6H",
            build_number=build_num,
            build_url=f"https://jenkins.internal.local/job/Storage-Full-Regression-6H/{build_num}/",
            baseline_branch=f"upstream/{baseline_branch}",
            mr_fork_branch=f"fork/{branch}",
            elapsed_minutes=15,
            estimated_total_minutes=360,
            poll_interval_minutes=15,
            next_poll_in_minutes=15,
            build_slot_released=True,
            external_state="RUNNING",
            diff_cases=[],
        )
        logs = [
            LogSpec("CI", f"[jenkins] 推送分支 {branch} 至 Fork 仓 ({repo_url})"),
            LogSpec("CI", "[jenkins] 触发外部 Jenkins 全量流水线，传入 repo_url + branch"),
            LogSpec("INFO", "[scheduler] 编译节点槽位已释放，进入低频轮询等待结果"),
        ]
        return logs, info

    def poll_ci_status(self, *, jenkins_info: JenkinsStatusInfo) -> JenkinsStatusInfo:
        return jenkins_info

    def fetch_diff_cases(
        self,
        *,
        scenario: DemoScenario,
        attempt: int,
        force_clean: bool = False,
    ) -> list[JenkinsDiffCase]:
        is_regression = scenario == "C_JENKINS_REGRESSION" and not force_clean and attempt == 1
        if is_regression:
            return [
                JenkinsDiffCase(
                    case_name="MetricsFlushTimerJitterTest",
                    suite="observability/timers",
                    baseline_result="PASS",
                    mr_result="FAIL",
                    verdict="FLAKY",
                    kb_match="KB-2 #FLAKY-109",
                    diff_snippet="Expected flush_latency < 50ms, actual 53ms",
                    ai_reason="KB-2 已知共享主机定时器抖动误报。",
                ),
                JenkinsDiffCase(
                    case_name="TxnWaiterOrderTest",
                    suite="txn/lock_table",
                    baseline_result="PASS",
                    mr_result="FAIL",
                    verdict="CODE_REGRESSION",
                    diff_snippet="waiter_ack_seq mismatch after early unlock",
                    ai_reason="MR 修改导致并发唤醒顺序改变，属于真实代码回归。",
                ),
            ]

        return [
            JenkinsDiffCase(
                case_name="MetricsFlushTimerJitterTest",
                suite="observability/timers",
                baseline_result="PASS",
                mr_result="FAIL",
                verdict="FLAKY",
                kb_match="KB-2 #FLAKY-109",
                diff_snippet="Expected flush_latency < 50ms, actual 52ms",
                ai_reason="命中 KB-2 误报库，基线近期同样偶发失败，无真实回归。",
            )
        ]
