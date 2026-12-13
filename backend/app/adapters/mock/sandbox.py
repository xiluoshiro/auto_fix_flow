"""Mock SandboxAdapter simulating 3-min T-version repro, C++ incremental build, and make ***check."""

from __future__ import annotations

from ...schemas import (
    CMakeDecision,
    DemoScenario,
    GdbSnapshot,
    JudgeResult,
    TargetedCheckCase,
)
from ..interfaces import BuildVerifyResult, LogSpec, ReproResult, TargetedCheckResult


class MockSandboxAdapter:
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
        short_desc = description[:72]
        logs = [
            LogSpec("INFO", f"[t-repro] 拉起问题版本容器 {t_version} ({deployment_topology})..."),
            LogSpec("ERROR", f"[t-repro] 稳定复现工单报错: {short_desc}"),
            LogSpec("GDB", "[gdb-cli] 附加容器进程捕获栈帧与本地变量快照 (exit_code=139)"),
        ]
        snapshot = GdbSnapshot(
            signal="SIGSEGV",
            process_name="storage_server",
            pid=5120,
            thread_summary='Thread 3 "worker-loop" crashed inside target routine',
            backtrace=[
                "#0 0x000055a1c4209b1c in SessionManager::evictExpired at src/network/session_manager.cpp:118",
                "#1 0x000055a1c4208e44 in HeartbeatWorker::runSweepTick at src/network/heartbeat_worker.cpp:74",
            ],
            locals={"sessions_.size()": "64", "expired_count": "1"},
        )
        return ReproResult(logs=logs, gdb_snapshot=snapshot, runner_node="node-build-02")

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
        if cmake_decision is not None:
            compile_log = (
                f"[cmake-detector] {cmake_decision.reason} -> 重新执行 cmake + make -j4 (~{cmake_decision.estimated_minutes}m)"
                if cmake_decision.need_cmake
                else f"[cmake-detector] {cmake_decision.reason} -> 跳过 cmake，执行增量 make -j4 (~{cmake_decision.estimated_minutes}m)"
            )
            summary_suffix = "重跑 CMake + 增量编译" if cmake_decision.need_cmake else "纯增量 make 编译"
            judge = JudgeResult(
                title="修复补丁与增量编译复核",
                verdict="人工覆盖 Patch 已通过编译与问题复核",
                confidence_note="已验证编译通过与问题解决",
                summary=f"已完成{summary_suffix}与原始缺陷验证，满足零测试作弊边界。",
                kb_references=[],
                recommendations=["建议确认业务语义后进入定向 make ***check"],
            )
        else:
            compile_log = (
                f"[build] 首次构建完成 ({base_branch} / {build_mode}, cmake + make -j4, ccache 缓存写入)"
                if attempt == 1
                else "[build] 检测到保留的 build 目录，仅改 .cpp 文件 -> 跳过 cmake，增量 make -j4 (~5min 级别)"
            )
            judge = JudgeResult(
                title="修复补丁与增量编译复核",
                verdict="原始复现脚本已转绿",
                confidence_note="已验证编译通过与问题解决",
                summary="修复代码仅触及业务源码，满足增量编译规则与零测试作弊边界。",
                kb_references=[],
                recommendations=["建议确认业务语义后进入定向 make ***check"],
            )

        logs = [
            LogSpec("MAKE", compile_log),
            LogSpec(
                "MAKE",
                "[verify] 增量重编通过 (0 errors, 0 warnings)，原始问题复现脚本转绿 (exit_code=0)",
            ),
        ]
        return BuildVerifyResult(
            logs=logs,
            patch_content=patch_content,
            judge=judge,
            exit_code=0,
            runner_node="node-build-03",
        )

    def run_targeted_check(
        self,
        *,
        run_id: str,
        deployment_topology: str,
        build_mode: str,
        description: str,
    ) -> TargetedCheckResult:
        cmd = f"make storage_unit_check SUITE=cases/{deployment_topology}"
        cases = [
            TargetedCheckCase(
                name="SessionSweepStressTest",
                suite_path=f"cases/{deployment_topology}/network",
                matched_by="rg 关键字匹配",
                status="PASS",
                duration_sec=54,
            ),
            TargetedCheckCase(
                name="ClusterHeartbeatHaTest",
                suite_path=f"cases/{deployment_topology}/ha",
                matched_by="部署形态目录映射",
                status="PASS",
                duration_sec=88,
            ),
        ]
        logs = [
            LogSpec(
                "INFO",
                f"[targeted] 根据部署形态({deployment_topology}) + 编包方式({build_mode}) 匹配相关测试子目录",
            ),
            LogSpec("MAKE", "[targeted] 在编译目录执行 make ***check 定向验证..."),
            LogSpec("INFO", "[targeted] 定向测试 2/2 全部 PASS"),
        ]
        return TargetedCheckResult(
            logs=logs,
            command=cmd,
            cases=cases,
            runner_node="node-build-03",
        )
