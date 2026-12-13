"""Mock FastGPTAdapter and NotifierAdapter."""

from __future__ import annotations

import logging

from ...schemas import JenkinsDiffCase, JudgeResult, KbReference, StageKey
from ..interfaces import LogSpec

logger = logging.getLogger(__name__)


class MockFastGPTAdapter:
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
        logs = [
            LogSpec(
                "INFO",
                f"[intake] 解析工单 {ticket_id}: 版本={t_version}, 分支={base_branch}, 部署={deployment_topology}, 编包={build_mode}",
            ),
            LogSpec("INFO", "[intake] 历史案例检索完成，生成问题规格"),
        ]
        judge = JudgeResult(
            title="工单解析与历史检索",
            verdict="已提取关键缺陷特征，可进入 T 版本复现",
            confidence_note="KB-1 检索完成",
            summary=f"工单 {ticket_id} 描述已结构化解析，基线分支 {base_branch}。",
            kb_references=[
                KbReference(
                    kb="KB-1",
                    ref_id="CASE-2026-0412",
                    title="连接池定时清理时 std::map erase 导致野指针迭代器自增",
                    snippet="在循环中调用 erase(it) 后继续 ++it 触发 SIGSEGV，需接收 erase 返回值并 continue。",
                )
            ],
            recommendations=[f"在 T 版本 {t_version} ({deployment_topology}) 中执行复现并采集 gdb 快照"],
        )
        return logs, judge

    def triage_ci_diffs(
        self,
        *,
        diff_cases: list[JenkinsDiffCase],
        has_regression: bool,
    ) -> tuple[list[LogSpec], JudgeResult]:
        logs = [
            LogSpec("CI", "[jenkins] 模拟 6h 全量检查完成：基线与 Fork 分支对比已拉取"),
            LogSpec(
                "ERROR" if has_regression else "INFO",
                "[ci-triage] AI Diff 归因发现 1 项 CODE_REGRESSION，建议回退至 build_and_fix 重修"
                if has_regression
                else "[ci-triage] AI Diff 归因确认仅 1 项 KB-2 已知抖动，无真实代码回归",
            ),
        ]
        judge = JudgeResult(
            title="Jenkins 6h 全量对比归因",
            verdict="存在 MR 回归差异，待人工决策或回退重修"
            if has_regression
            else "零真实回归差异，可提交 Draft MR",
            confidence_note="1 项 CODE_REGRESSION / 1 项 FLAKY" if has_regression else "仅命中 KB-2 误报",
            summary=(
                "检测到业务回归用例失败，点击「回退至编译修复重修」可将差异注入第 2 轮修复。"
                if has_regression
                else "全部核心功能用例与基线一致通过。"
            ),
            kb_references=[
                KbReference(
                    kb="KB-2",
                    ref_id="FLAKY-109",
                    title="共享 CPU 节点统计定时器阈值抖动",
                    snippet="与本缺陷修改模块无交集。",
                )
            ],
            recommendations=["回退至 build_and_fix 重修"] if has_regression else ["放行并生成 Draft MR"],
        )
        return logs, judge

    def ingest_post_merge_kb(
        self,
        *,
        run_id: str,
        ticket_id: str,
        patch_content: str | None,
    ) -> tuple[list[LogSpec], JudgeResult]:
        logs = [
            LogSpec("INFO", "[post-merge] 收到 MR 合入事件，已提取最终人工合入 Diff"),
            LogSpec("INFO", "[post-merge] FastGPT app_kb_ingest 已将根因与修复模式入库 KB-1"),
        ]
        judge = JudgeResult(
            title="KB-1 知识库回流完成",
            verdict=f"已入库 KB-1 #{ticket_id}",
            confidence_note="闭环完成",
            summary="最终合入 Diff 已脱敏浓缩并更新到历史修复知识库，供后续工单检索复用。",
            kb_references=[],
            recommendations=[],
        )
        return logs, judge


class MockNotifierAdapter:
    def notify_waiting_human(
        self,
        *,
        run_id: str,
        ticket_id: str,
        stage_key: StageKey,
        attempt: int,
    ) -> None:
        logger.info("[MockNotifier] WAITING_HUMAN run=%s ticket=%s stage=%s attempt=%s", run_id, ticket_id, stage_key, attempt)

    def notify_stage_auto_passed(
        self,
        *,
        run_id: str,
        ticket_id: str,
        stage_key: StageKey,
        attempt: int,
    ) -> None:
        logger.info("[MockNotifier] AUTO_PASSED run=%s ticket=%s stage=%s attempt=%s", run_id, ticket_id, stage_key, attempt)

    def notify_run_finished(
        self,
        *,
        run_id: str,
        ticket_id: str,
        status: str,
        mr_url: str | None = None,
    ) -> None:
        logger.info("[MockNotifier] FINISHED run=%s ticket=%s status=%s mr=%s", run_id, ticket_id, status, mr_url)
