"""Idempotent initial data seeding matching frontend demo runs, policy, and runner nodes."""

from __future__ import annotations

from ..adapters.mock.patches import SAMPLE_FIX_PATCH_SESSION, SAMPLE_FIX_PATCH_TXN
from ..config import Settings
from ..schemas import ALL_STAGE_ORDER, DEFAULT_STAGE_GATES, StageKey
from .database import SessionFactory
from .models import GlobalPolicyORM, HumanActionORM, PipelineRunORM, RunnerNodeORM, StageAttemptORM


def _build_initial_stages_state(gates: dict[str, str]) -> dict[str, dict]:
    return {
        stage_key: {
            "stageKey": stage_key,
            "status": "PENDING",
            "gateMode": gates.get(stage_key, "MANUAL"),
            "currentAttempt": 0,
        }
        for stage_key in ALL_STAGE_ORDER
    }


def seed_initial_data(session_factory: SessionFactory, settings: Settings) -> None:
    with session_factory() as db:
        if db.get(GlobalPolicyORM, "default") is None:
            db.add(
                GlobalPolicyORM(
                    id="default",
                    enable_im_bot_notify=True,
                    im_bot_channel="#autofix-alerts",
                    stage_gates_json=dict(DEFAULT_STAGE_GATES),
                    updated_by="陈工",
                    updated_at="2026-12-12 18:20:00",
                )
            )

        if db.query(RunnerNodeORM).count() == 0:
            db.add_all(
                [
                    RunnerNodeORM(
                        node_id="node-ctrl-01",
                        hostname="autofix-ctrl-01.internal",
                        role_label="主控节点（调度与 AI 分析）",
                        cpu_model="Intel(R) Xeon(R) Gold 6151 CPU @ 3.00GHz",
                        cpu_cores=16,
                        docker_version="18.09.9",
                        queues_json=["host_ai_agent", "control_plane"],
                        max_concurrency=2,
                        active_tasks=1,
                        make_jobs_cap=0,
                        ccache_enabled=False,
                        ccache_hit_rate="-",
                        status="ONLINE",
                        last_heartbeat="3s 前",
                    ),
                    RunnerNodeORM(
                        node_id="node-build-02",
                        hostname="builder-xeon-02.internal",
                        role_label="编译节点（构建与 T 版复现）",
                        cpu_model="Intel(R) Xeon(R) Gold 6151 CPU @ 3.00GHz",
                        cpu_cores=16,
                        docker_version="18.09.9",
                        queues_json=["cpp_build", "t_repro"],
                        max_concurrency=1,
                        active_tasks=1,
                        make_jobs_cap=4,
                        ccache_enabled=True,
                        ccache_hit_rate="84.6%",
                        status="BUSY",
                        last_heartbeat="2s 前",
                    ),
                    RunnerNodeORM(
                        node_id="node-build-03",
                        hostname="builder-xeon-03.internal",
                        role_label="编译节点（构建与 T 版复现）",
                        cpu_model="Intel(R) Xeon(R) Gold 6151 CPU @ 3.00GHz",
                        cpu_cores=16,
                        docker_version="18.09.9",
                        queues_json=["cpp_build", "t_repro"],
                        max_concurrency=1,
                        active_tasks=0,
                        make_jobs_cap=4,
                        ccache_enabled=True,
                        ccache_hit_rate="79.2%",
                        status="ONLINE",
                        last_heartbeat="1s 前",
                    ),
                ]
            )

        if settings.seed_demo_data and db.query(PipelineRunORM).count() == 0:
            _seed_demo_runs(db, settings)

        db.commit()


def _seed_demo_runs(db, settings: Settings) -> None:
    # 1) RUN-2026-1042: build_and_fix WAITING_HUMAN with 3-file SAMPLE_FIX_PATCH_SESSION
    gates_1042 = dict(DEFAULT_STAGE_GATES)
    state_1042 = _build_initial_stages_state(gates_1042)
    state_1042["intake"].update({"status": "PASSED", "currentAttempt": 1})
    state_1042["reproduce_t_version"].update({"status": "PASSED", "currentAttempt": 1})
    state_1042["build_and_fix"].update({"status": "WAITING_HUMAN", "currentAttempt": 1})

    db.add(
        PipelineRunORM(
            id="RUN-2026-1042",
            ticket_id="BUG-8901",
            title="心跳超时清理会话时偶发 SIGSEGV 崩溃",
            repo_key=settings.fixed_repo_key,
            repo_url=settings.fixed_repo_url,
            fork_repo_url=settings.fixed_fork_repo_url,
            base_branch=settings.default_base_branch,
            fork_branch="ai-fix/BUG-8901",
            t_version="508.0.T1.B300",
            deployment_topology="distributed",
            build_mode="release",
            description="三节点分布式集群在节点网络抖动导致批量心跳超时时，storage_server 进程偶发 SIGSEGV 崩溃（SessionManager::evictExpired）。",
            creator_id="emp-1024",
            creator_name="张工",
            scenario="A_SMOOTH",
            status="WAITING_HUMAN",
            current_stage="build_and_fix",
            show_extension_stages=False,
            policy_snapshot_json=gates_1042,
            stages_state_json=state_1042,
            created_at="2026-12-12 21:10:00",
            updated_at="2026-12-12 21:20:41",
        )
    )
    db.flush()

    db.add_all(
        [
            StageAttemptORM(
                run_id="RUN-2026-1042",
                stage_key="intake",
                attempt=1,
                status="PASSED",
                started_at="2026-12-12 21:10:02",
                finished_at="2026-12-12 21:10:05",
                duration_label="3s",
                runner_node="node-ctrl-01",
                logs_json=[
                    {"id": "1", "ts": "21:10:02", "level": "INFO", "text": "[intake] 解析建单 BUG-8901，目标 T 版本: 508.0.T1.B300"},
                    {"id": "2", "ts": "21:10:03", "level": "INFO", "text": "[intake] 仓库校验: upstream/dev_storage -> fork/autofix-bot"},
                    {"id": "3", "ts": "21:10:05", "level": "INFO", "text": "[intake] 历史案例检索命中 2 条相似记录，自动通过"},
                ],
                judge_json={
                    "title": "工单解析与历史检索",
                    "verdict": "可定位缺陷 · 建议按指针/迭代器失效方向排查",
                    "confidenceNote": "历史库 KB-1 命中 2 例",
                    "summary": "问题描述与心跳超时触发段错误强相关，已提取关键符号 SessionManager::evictExpired。",
                    "kbReferences": [
                        {
                            "kb": "KB-1",
                            "refId": "CASE-2026-0412",
                            "title": "连接池定时清理时 std::map erase 导致野指针迭代器自增",
                            "snippet": "在循环中调用 erase(it) 后继续 ++it 触发 SIGSEGV，需接收 erase 返回值并 continue。",
                        }
                    ],
                    "recommendations": ["优先在 508.0.T1.B300 集群模式复现并抓取 SIGSEGV 栈帧"],
                },
            ),
            StageAttemptORM(
                run_id="RUN-2026-1042",
                stage_key="reproduce_t_version",
                attempt=1,
                status="PASSED",
                started_at="2026-12-12 21:10:06",
                finished_at="2026-12-12 21:13:18",
                duration_label="3m 12s",
                runner_node="node-build-02",
                logs_json=[
                    {"id": "1", "ts": "21:10:07", "level": "INFO", "text": "[t-repro] node-build-02 拉起 T 版本容器 508.0.T1.B300"},
                    {"id": "2", "ts": "21:12:52", "level": "ERROR", "text": "[t-repro] 触发心跳超时压测: storage_node_1 exited with SIGSEGV"},
                    {"id": "3", "ts": "21:13:15", "level": "GDB", "text": "[gdb-cli] 捕获堆栈: #0 SessionManager::evictExpired at session_manager.cpp:118"},
                ],
                gdb_snapshot_json={
                    "signal": "SIGSEGV (Segmentation fault)",
                    "processName": "storage_server",
                    "pid": 4182,
                    "threadSummary": 'Thread 4 (Thread 0x7f8821ffb700 "hb-sweeper") received signal SIGSEGV',
                    "backtrace": [
                        "#0  0x000055a1c4209b1c in SessionManager::evictExpired (this=0x7f88140092a0, now_ms=1765545172401) at src/network/session_manager.cpp:118",
                        "#1  0x000055a1c4208e44 in HeartbeatWorker::runSweepTick (this=0x7f8814008100) at src/network/heartbeat_worker.cpp:74",
                        "#2  0x00007f8832119ea5 in start_thread () from /lib64/libpthread.so.0",
                    ],
                    "locals": {
                        "evicted": "1",
                        "it._M_node": "0x7f880c014f80 (freed memory)",
                        "sessions_.size()": "128",
                    },
                },
                judge_json={
                    "title": "T 版本复现与 GDB 快照",
                    "verdict": "已稳定复现原始 SIGSEGV",
                    "confidenceNote": "栈帧命中 SessionManager::evictExpired:118",
                    "summary": "gdb-cli 捕获到 sessions_.erase(it) 后迭代器失效解引用崩溃，复现证据已归档。",
                    "kbReferences": [],
                    "recommendations": ["修改 session_manager 相关源码并增量重编验证"],
                },
            ),
            StageAttemptORM(
                run_id="RUN-2026-1042",
                stage_key="build_and_fix",
                attempt=1,
                status="WAITING_HUMAN",
                started_at="2026-12-12 21:13:20",
                duration_label="7m 21s",
                runner_node="node-build-02",
                is_cold_build=False,
                patch_content=SAMPLE_FIX_PATCH_SESSION,
                workspace_hold_json={
                    "held": True,
                    "nodeHost": "builder-xeon-02.internal",
                    "containerId": "af_cpp_8901_a1",
                    "workspacePath": "/var/lib/autofix/workspaces/RUN-2026-1042/src",
                    "buildDir": "/var/lib/autofix/workspaces/RUN-2026-1042/build",
                },
                logs_json=[
                    {"id": "1", "ts": "21:13:22", "level": "INFO", "text": "[build] node-build-02 复用预热工作区与 ccache 卷"},
                    {"id": "2", "ts": "21:18:10", "level": "MAKE", "text": "[build] 检测到 CMakeCache.txt，执行增量 make -j4 storage_server"},
                    {"id": "3", "ts": "21:18:45", "level": "INFO", "text": "[ai-agent] 修改 session_manager.h / session_manager.cpp / heartbeat_worker.cpp"},
                    {"id": "4", "ts": "21:19:02", "level": "MAKE", "text": "[verify] 仅改既有 .h/.cpp -> 跳过 cmake，增量 make 完成 (1m12s)"},
                    {"id": "5", "ts": "21:20:40", "level": "INFO", "text": "[verify] 重跑复现压测 500 会话无崩溃 (exit_code=0)"},
                    {"id": "6", "ts": "21:20:41", "level": "HUMAN", "text": "[gate] 当前步骤需人工审批确认"},
                ],
                judge_json={
                    "title": "修复补丁与编译复核",
                    "verdict": "3 个文件的修改已通过增量编译与原始压测复核",
                    "confidenceNote": "跳过 cmake，增量 make 通过",
                    "summary": "修复 erase 迭代器失效问题并补充 HeartbeatWorker 空指针防护，重跑 T 版复现压测无 SIGSEGV。",
                    "kbReferences": [
                        {
                            "kb": "KB-1",
                            "refId": "CASE-2026-0412",
                            "title": "连接池定时清理时 std::map erase 导致野指针迭代器自增",
                            "snippet": "采用标准关联容器安全删除惯用法。",
                        }
                    ],
                    "recommendations": ["审阅 3 个文件的变更后放行进入定向验证"],
                },
            ),
        ]
    )
    db.add(
        HumanActionORM(
            id="act-seed-1",
            run_id="RUN-2026-1042",
            stage_key="intake",
            attempt=1,
            operator_id="system",
            operator_name="自动策略",
            operator_role="admin",
            action_type="APPROVE",
            comment="自动通过，进入环境复现",
            created_at="2026-12-12 21:10:05",
        )
    )

    # 2) RUN-2026-1039: C_JENKINS_REGRESSION waiting at jenkins_full_ci
    gates_1039 = dict(DEFAULT_STAGE_GATES)
    gates_1039["build_and_fix"] = "AUTO"
    state_1039 = _build_initial_stages_state(gates_1039)
    for key in ("intake", "reproduce_t_version", "build_and_fix", "targeted_check"):
        state_1039[key].update({"status": "PASSED", "currentAttempt": 1})
    state_1039["jenkins_full_ci"].update({"status": "WAITING_HUMAN", "currentAttempt": 1})

    db.add(
        PipelineRunORM(
            id="RUN-2026-1039",
            ticket_id="BUG-8819",
            title="高并发事务回滚导致锁表唤醒死锁",
            repo_key=settings.fixed_repo_key,
            repo_url=settings.fixed_repo_url,
            fork_repo_url=settings.fixed_fork_repo_url,
            base_branch=settings.default_base_branch,
            fork_branch="ai-check/BUG-8819",
            t_version="508.0.T1.B296",
            deployment_topology="distributed",
            build_mode="debug",
            description="多事务并发回滚并触发等待者唤醒时，持有 shard_lock 调用回调引发死锁（Deadlock in TxnLockTable::rollbackEntry）。",
            creator_id="emp-2011",
            creator_name="李工",
            scenario="C_JENKINS_REGRESSION",
            status="WAITING_HUMAN",
            current_stage="jenkins_full_ci",
            show_extension_stages=False,
            policy_snapshot_json=gates_1039,
            stages_state_json=state_1039,
            created_at="2026-12-12 14:00:00",
            updated_at="2026-12-12 20:18:50",
        )
    )
    db.flush()

    db.add_all(
        [
            StageAttemptORM(
                run_id="RUN-2026-1039",
                stage_key="intake",
                attempt=1,
                status="PASSED",
                started_at="2026-12-12 14:00:00",
                finished_at="2026-12-12 14:00:04",
                duration_label="4s",
                runner_node="node-ctrl-01",
                logs_json=[{"id": "1", "ts": "14:00:02", "level": "INFO", "text": "[intake] 工单 BUG-8819 已受理"}],
            ),
            StageAttemptORM(
                run_id="RUN-2026-1039",
                stage_key="reproduce_t_version",
                attempt=1,
                status="PASSED",
                started_at="2026-12-12 14:00:05",
                finished_at="2026-12-12 14:03:12",
                duration_label="3m 07s",
                runner_node="node-build-03",
                logs_json=[{"id": "1", "ts": "14:03:10", "level": "ERROR", "text": "[t-repro] 事务回滚并发压测复现锁等待超时死锁 (exit_code=124)"}],
            ),
            StageAttemptORM(
                run_id="RUN-2026-1039",
                stage_key="build_and_fix",
                attempt=1,
                status="PASSED",
                started_at="2026-12-12 14:03:15",
                finished_at="2026-12-12 14:16:40",
                duration_label="13m 25s",
                runner_node="node-build-03",
                patch_content=SAMPLE_FIX_PATCH_TXN,
                logs_json=[{"id": "1", "ts": "14:15:20", "level": "MAKE", "text": "[verify] 增量 make -j4 成功，事务回滚死锁复现脚本通过"}],
            ),
            StageAttemptORM(
                run_id="RUN-2026-1039",
                stage_key="targeted_check",
                attempt=1,
                status="PASSED",
                started_at="2026-12-12 14:16:42",
                finished_at="2026-12-12 14:24:11",
                duration_label="7m 29s",
                runner_node="node-build-03",
                targeted_check_command="make storage_unit_check SUITE=cases/distributed/txn_rollback",
                targeted_cases_json=[
                    {"name": "TxnRollbackBasicTest", "suitePath": "cases/distributed/txn_rollback", "matchedBy": 'rg "rollbackEntry|lock_table"', "status": "PASS", "durationSec": 42},
                    {"name": "TxnConcurrentAbortTest", "suitePath": "cases/distributed/txn_rollback", "matchedBy": "部署形态子目录映射", "status": "PASS", "durationSec": 118},
                ],
                logs_json=[{"id": "1", "ts": "14:24:11", "level": "MAKE", "text": "[targeted] make storage_unit_check 执行通过 (2/2 PASS)"}],
            ),
            StageAttemptORM(
                run_id="RUN-2026-1039",
                stage_key="jenkins_full_ci",
                attempt=1,
                status="WAITING_HUMAN",
                started_at="2026-12-12 14:24:15",
                duration_label="5h 54m",
                runner_node="jenkins-ci-cluster",
                logs_json=[
                    {"id": "1", "ts": "14:24:18", "level": "CI", "text": "[jenkins] 已推送 commit 到 Fork 分支 ai-check/BUG-8819，触发 Jenkins #4512"},
                    {"id": "2", "ts": "20:18:48", "level": "ERROR", "text": "[ci-triage] 发现 2 项差异: 1 项用例抖动, 1 项代码回归 (TxnWaiterOrderTest)"},
                ],
                jenkins_info_json={
                    "jobName": "Storage-Full-Regression-6H",
                    "buildNumber": 4512,
                    "buildUrl": "https://jenkins.internal.local/job/Storage-Full-Regression-6H/4512/",
                    "baselineBranch": "upstream/dev_storage",
                    "mrForkBranch": "fork/ai-check/BUG-8819",
                    "elapsedMinutes": 354,
                    "estimatedTotalMinutes": 360,
                    "pollIntervalMinutes": 15,
                    "nextPollInMinutes": 0,
                    "buildSlotReleased": True,
                    "externalState": "COMPLETED_DIFFS",
                    "diffCases": [
                        {
                            "caseName": "MetricsFlushTimerJitterTest",
                            "suite": "observability/timers",
                            "baselineResult": "PASS",
                            "mrResult": "FAIL",
                            "verdict": "FLAKY",
                            "kbMatch": "KB-2 #FLAKY-109",
                            "diffSnippet": "Expected flush_latency < 50ms, actual 54ms on shared CPU host",
                            "aiReason": "KB-2 记录的高负载定时器抖动误报，与锁表改动无调用链关联。",
                        },
                        {
                            "caseName": "TxnWaiterOrderTest",
                            "suite": "txn/lock_table",
                            "baselineResult": "PASS",
                            "mrResult": "FAIL",
                            "verdict": "CODE_REGRESSION",
                            "diffSnippet": "Assertion failed: waiter_ack_seq == expected_seq (got 2, expected 1)",
                            "aiReason": "MR 补丁提前释放 shard_lock 后再 notifyWaiters，并发事务插队导致唤醒顺序改变。",
                        },
                    ],
                },
                judge_json={
                    "title": "Jenkins 全量对比与差异归因",
                    "verdict": "检测到 1 项 MR 真实回归（建议回退重修）",
                    "confidenceNote": "1 项命中 KB-2 误报库，1 项定位至 lock_table.cpp 提前解锁",
                    "summary": "点击「回退重修」可将提前解锁导致的并发唤醒顺序问题注入下一轮修复。",
                    "kbReferences": [],
                    "recommendations": ["点击「回退重修」触发编译修复第 2 轮"],
                },
            ),
        ]
    )

    # 3) RUN-2026-1041: B_AI_DRIFT_STEER running at build_and_fix for steer demo
    gates_1041 = dict(DEFAULT_STAGE_GATES)
    state_1041 = _build_initial_stages_state(gates_1041)
    state_1041["intake"].update({"status": "PASSED", "currentAttempt": 1})
    state_1041["reproduce_t_version"].update({"status": "PASSED", "currentAttempt": 1})
    state_1041["build_and_fix"].update({"status": "RUNNING", "currentAttempt": 1})

    db.add(
        PipelineRunORM(
            id="RUN-2026-1041",
            ticket_id="BUG-8910",
            title="配置热加载时未加锁读取导致路由表空指针",
            repo_key=settings.fixed_repo_key,
            repo_url=settings.fixed_repo_url,
            fork_repo_url=settings.fixed_fork_repo_url,
            base_branch=settings.default_base_branch,
            fork_branch="ai-check/BUG-8910",
            t_version="508.0.T1.B300",
            deployment_topology="standalone",
            build_mode="relwithdebinfo",
            description="触发配置热加载后，RouterTable::lookup 偶发访问已销毁旧指针导致崩溃。",
            creator_id="emp-1024",
            creator_name="张工",
            scenario="B_AI_DRIFT_STEER",
            status="RUNNING",
            current_stage="build_and_fix",
            show_extension_stages=False,
            policy_snapshot_json=gates_1041,
            stages_state_json=state_1041,
            created_at="2026-12-12 20:40:00",
            updated_at="2026-12-12 20:52:10",
        )
    )
    db.flush()

    db.add_all(
        [
            StageAttemptORM(
                run_id="RUN-2026-1041",
                stage_key="intake",
                attempt=1,
                status="PASSED",
                started_at="2026-12-12 20:40:00",
                finished_at="2026-12-12 20:40:03",
                duration_label="3s",
                runner_node="node-ctrl-01",
                logs_json=[{"id": "1", "ts": "20:40:02", "level": "INFO", "text": "[intake] 解析建单 BUG-8910"}],
            ),
            StageAttemptORM(
                run_id="RUN-2026-1041",
                stage_key="reproduce_t_version",
                attempt=1,
                status="PASSED",
                started_at="2026-12-12 20:40:04",
                finished_at="2026-12-12 20:43:10",
                duration_label="3m 06s",
                runner_node="node-build-02",
                logs_json=[{"id": "1", "ts": "20:43:08", "level": "ERROR", "text": "[t-repro] 热加载压测稳定复现 SIGSEGV"}],
            ),
            StageAttemptORM(
                run_id="RUN-2026-1041",
                stage_key="build_and_fix",
                attempt=1,
                status="RUNNING",
                started_at="2026-12-12 20:43:12",
                runner_node="node-build-03",
                is_cold_build=True,
                workspace_hold_json={
                    "held": False,
                    "nodeHost": "builder-xeon-03.internal",
                    "containerId": "af_cpp_BUG-8910_a1",
                    "workspacePath": "/var/lib/autofix/workspaces/RUN-2026-1041/src",
                    "buildDir": "/var/lib/autofix/workspaces/RUN-2026-1041/build",
                },
                logs_json=[
                    {"id": "1", "ts": "20:43:15", "level": "INFO", "text": "[build] 冷构建首次初始化: cmake + make -j4 + make install (ccache 启用)..."},
                    {"id": "2", "ts": "20:52:09", "level": "WARN", "text": "[ai-agent] 未聚焦工单关键栈帧，误入 src/config/config_parser.cpp 进行盲目加日志..."},
                    {"id": "3", "ts": "20:52:10", "level": "WARN", "text": "[ai-agent] 正在反复尝试修改 cmake 编译选项并排查无关模块 config_parser.cpp (疑似方向跑偏，可点击下方「打断并注入人工思路」)..."},
                ],
            ),
        ]
    )
