"""Mock CodingAgentAdapter supporting Scenarios A/B/C and user_context reservation."""

from __future__ import annotations

from ...schemas import DemoScenario
from ..interfaces import CodingAgentPatchResult, LogSpec, UserContext
from .patches import SAMPLE_FIX_PATCH_SESSION, SAMPLE_FIX_PATCH_TXN


class MockCodingAgentAdapter:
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
        if scenario == "B_AI_DRIFT_STEER" and attempt == 1 and not human_feedback and not force_success:
            logs = [
                LogSpec("INFO", "[build] 冷构建首次初始化: cmake + make -j4 + make install (ccache 启用)..."),
                LogSpec("MAKE", "[build] 编译基线通过 (耗时模拟压缩)"),
                LogSpec("WARN", "[ai-agent] 未聚焦工单关键栈帧，误入 src/config/config_parser.cpp 进行盲目加日志..."),
                LogSpec(
                    "WARN",
                    "[ai-agent] 正在反复尝试修改 cmake 编译选项并排查无关模块 config_parser.cpp (疑似方向跑偏，可点击下方「打断并注入人工思路」)...",
                ),
            ]
            return CodingAgentPatchResult(
                logs=logs,
                patch_content=None,
                drifted=True,
                summary="AI 定位方向疑似跑偏，等待人工打断注入提示",
            )

        patch = (
            SAMPLE_FIX_PATCH_TXN
            if scenario == "C_JENKINS_REGRESSION" and not force_success and attempt == 1
            else SAMPLE_FIX_PATCH_SESSION
        )
        actor_note = f" (user={user_context.employee_no})" if user_context else ""
        if human_feedback:
            logs = [
                LogSpec(
                    "INFO",
                    f"[ai-agent] 已注入人工最高优先级提示：「{human_feedback}」，精准收敛修改方案{actor_note}",
                )
            ]
        else:
            logs = [
                LogSpec("INFO", f"[ai-agent] 宿主机 AI Agent 定位根因并生成 fix.patch{actor_note}")
            ]

        return CodingAgentPatchResult(
            logs=logs,
            patch_content=patch,
            drifted=False,
            summary="已生成修复补丁",
        )
