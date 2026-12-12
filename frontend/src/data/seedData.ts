import {
  STAGE_DEFINITIONS,
  type GateMode,
  type GlobalPipelinePolicy,
  type PipelineRun,
  type RepoPolicy,
  type RunnerNode,
  type StageExecution,
  type StageKey,
} from '../types/pipeline';

export const DEFAULT_STAGE_GATES: Record<StageKey, GateMode> = {
  intake: 'AUTO',
  reproduce_t_version: 'AUTO',
  build_and_fix: 'MANUAL',
  targeted_check: 'AUTO',
  jenkins_full_ci: 'MANUAL',
  create_mr: 'MANUAL',
  post_merge_sync: 'AUTO',
  ai_code_review: 'AUTO',
  ticket_auto_fill: 'MANUAL',
};

export const INITIAL_GLOBAL_POLICY: GlobalPipelinePolicy = {
  enableImBotNotify: true,
  imBotChannel: '#autofix-alerts',
  stageGates: { ...DEFAULT_STAGE_GATES },
  updatedBy: '陈工',
  updatedAt: '2026-12-12 18:20:00',
};

export const INITIAL_POLICIES: RepoPolicy[] = [
  {
    repoKey: 'core-storage-engine',
    repoUrl: 'https://git.internal.local/upstream/core-storage-engine.git',
    forkRepoUrl: 'https://git.internal.local/autofix-bot/core-storage-engine.git',
    defaultBaseBranch: 'main',
    defaultDeploymentTopology: 'distributed-3node-ha',
    availableTopologies: ['standalone-single', 'distributed-3node-ha', 'edge-compact'],
    makeCheckTarget: 'make storage_unit_check',
  },
  {
    repoKey: 'cluster-raft-gateway',
    repoUrl: 'https://git.internal.local/upstream/cluster-raft-gateway.git',
    forkRepoUrl: 'https://git.internal.local/autofix-bot/cluster-raft-gateway.git',
    defaultBaseBranch: 'release/v4.2',
    defaultDeploymentTopology: 'multi-dc-raft',
    availableTopologies: ['single-cluster', 'multi-dc-raft'],
    makeCheckTarget: 'make raft_reg_check',
  },
];

export const INITIAL_RUNNER_NODES: RunnerNode[] = [
  {
    nodeId: 'node-ctrl-01',
    hostname: 'autofix-ctrl-01.internal',
    roleLabel: '主控节点（调度与 AI 分析）',
    cpuModel: 'Intel(R) Xeon(R) Gold 6151 CPU @ 3.00GHz',
    cpuCores: 16,
    dockerVersion: '18.09.9',
    queues: ['host_ai_agent', 'control_plane'],
    maxConcurrency: 2,
    activeTasks: 1,
    makeJobsCap: 0,
    ccacheEnabled: false,
    ccacheHitRate: '-',
    status: 'ONLINE',
    lastHeartbeat: '3s 前',
  },
  {
    nodeId: 'node-build-02',
    hostname: 'builder-xeon-02.internal',
    roleLabel: '编译节点（构建与 T 版复现）',
    cpuModel: 'Intel(R) Xeon(R) Gold 6151 CPU @ 3.00GHz',
    cpuCores: 16,
    dockerVersion: '18.09.9',
    queues: ['cpp_build', 't_repro'],
    maxConcurrency: 1,
    activeTasks: 1,
    makeJobsCap: 4,
    ccacheEnabled: true,
    ccacheHitRate: '84.6%',
    status: 'BUSY',
    lastHeartbeat: '2s 前',
  },
  {
    nodeId: 'node-build-03',
    hostname: 'builder-xeon-03.internal',
    roleLabel: '编译节点（构建与 T 版复现）',
    cpuModel: 'Intel(R) Xeon(R) Gold 6151 CPU @ 3.00GHz',
    cpuCores: 16,
    dockerVersion: '18.09.9',
    queues: ['cpp_build', 't_repro'],
    maxConcurrency: 1,
    activeTasks: 0,
    makeJobsCap: 4,
    ccacheEnabled: true,
    ccacheHitRate: '79.2%',
    status: 'ONLINE',
    lastHeartbeat: '1s 前',
  },
];

export const SAMPLE_FIX_PATCH_SESSION = `diff --git a/src/network/session_manager.h b/src/network/session_manager.h
index 1a20f4b..6c93d12 100644
--- a/src/network/session_manager.h
+++ b/src/network/session_manager.h
@@ -42,6 +42,7 @@ class SessionManager {
   size_t evictExpired(uint64_t now_ms);
   void registerCloseCallback(SessionCloseCb cb);
+  size_t activeSessionCount() const;
 
  private:
   void onSessionClosed(uint64_t session_id);
diff --git a/src/network/session_manager.cpp b/src/network/session_manager.cpp
index 4b9c210..8e7d341 100644
--- a/src/network/session_manager.cpp
+++ b/src/network/session_manager.cpp
@@ -112,11 +112,15 @@ size_t SessionManager::evictExpired(uint64_t now_ms) {
   std::lock_guard<std::mutex> lock(mu_);
   size_t evicted = 0;
   for (auto it = sessions_.begin(); it != sessions_.end();) {
-    if (it->second->isExpired(now_ms)) {
-      onSessionClosed(it->first);
-      sessions_.erase(it);
-      ++evicted;
-    }
-    ++it;
+    if (it->second && it->second->isExpired(now_ms)) {
+      const uint64_t sid = it->first;
+      it = sessions_.erase(it);
+      onSessionClosed(sid);
+      ++evicted;
+      continue;
+    }
+    ++it;
   }
   return evicted;
 }
diff --git a/src/network/heartbeat_worker.cpp b/src/network/heartbeat_worker.cpp
index 7f31c09..22b8e41 100644
--- a/src/network/heartbeat_worker.cpp
+++ b/src/network/heartbeat_worker.cpp
@@ -71,7 +71,9 @@ void HeartbeatWorker::runSweepTick() {
   const uint64_t now_ms = clock_->nowMillis();
   if (session_mgr_ == nullptr) {
     return;
   }
-  const size_t evicted = session_mgr_->evictExpired(now_ms);
-  metrics_->recordEvicted(evicted);
+  const size_t evicted = session_mgr_->evictExpired(now_ms);
+  if (evicted > 0 && metrics_ != nullptr) {
+    metrics_->recordEvicted(evicted);
+  }
 }
`;

export const SAMPLE_FIX_PATCH_TXN = `diff --git a/src/txn/lock_table.cpp b/src/txn/lock_table.cpp
index 91d2014..55a93e2 100644
--- a/src/txn/lock_table.cpp
+++ b/src/txn/lock_table.cpp
@@ -204,8 +204,10 @@ Status TxnLockTable::rollbackEntry(uint64_t txn_id) {
   std::unique_lock<std::shared_mutex> shard_lock(shard_mu_);
   auto it = active_txns_.find(txn_id);
   if (it == active_txns_.end()) {
     return Status::OK();
   }
-  notifyWaiters(it->second.waiters);
+  auto waiters = std::move(it->second.waiters);
   active_txns_.erase(it);
+  shard_lock.unlock();
+  notifyWaiters(waiters);
   return Status::OK();
 }
`;

function buildEmptyStages(gates: Record<StageKey, GateMode>): Record<StageKey, StageExecution> {
  const result = {} as Record<StageKey, StageExecution>;
  for (const def of STAGE_DEFINITIONS) {
    result[def.key] = {
      stageKey: def.key,
      status: 'PENDING',
      gateMode: gates[def.key] ?? 'MANUAL',
      currentAttempt: 0,
      attempts: [],
    };
  }
  return result;
}

function createRun1(): PipelineRun {
  const gates: Record<StageKey, GateMode> = { ...DEFAULT_STAGE_GATES };
  const stages = buildEmptyStages(gates);

  stages.intake = {
    stageKey: 'intake',
    status: 'PASSED',
    gateMode: gates.intake,
    currentAttempt: 1,
    attempts: [
      {
        attempt: 1,
        status: 'PASSED',
        startedAt: '2026-12-12 21:10:02',
        finishedAt: '2026-12-12 21:10:05',
        durationLabel: '3s',
        runnerNode: 'node-ctrl-01',
        logs: [
          { id: '1', ts: '21:10:02', level: 'INFO', text: '[intake] 解析建单 BUG-8901，目标 T 版本: T-20261212-01' },
          { id: '2', ts: '21:10:03', level: 'INFO', text: '[intake] 仓库校验: upstream/main -> fork/autofix-bot' },
          { id: '3', ts: '21:10:05', level: 'INFO', text: '[intake] 历史案例检索命中 2 条相似记录，自动通过' },
        ],
        judge: {
          title: '工单解析与历史检索',
          verdict: '可定位缺陷 · 建议按指针/迭代器失效方向排查',
          confidenceNote: '历史库 KB-1 命中 2 例',
          summary: '问题描述与心跳超时触发段错误强相关，已提取关键符号 SessionManager::evictExpired。',
          kbReferences: [
            {
              kb: 'KB-1',
              refId: 'CASE-2026-0412',
              title: '连接池定时清理时 std::map erase 导致野指针迭代器自增',
              snippet: '在循环中调用 erase(it) 后继续 ++it 触发 SIGSEGV，需接收 erase 返回值并 continue。',
            },
          ],
          recommendations: ['优先在 T-20261212-01 3节点集群模式复现并抓取 SIGSEGV 栈帧'],
        },
      },
    ],
  };

  stages.reproduce_t_version = {
    stageKey: 'reproduce_t_version',
    status: 'PASSED',
    gateMode: gates.reproduce_t_version,
    currentAttempt: 1,
    attempts: [
      {
        attempt: 1,
        status: 'PASSED',
        startedAt: '2026-12-12 21:10:06',
        finishedAt: '2026-12-12 21:13:18',
        durationLabel: '3m 12s',
        runnerNode: 'node-build-02',
        logs: [
          { id: '1', ts: '21:10:07', level: 'INFO', text: '[t-repro] node-build-02 拉起 T 版本容器 T-20261212-01' },
          { id: '2', ts: '21:12:52', level: 'ERROR', text: '[t-repro] 触发心跳超时压测: storage_node_1 exited with SIGSEGV' },
          { id: '3', ts: '21:13:15', level: 'GDB', text: '[gdb-cli] 捕获堆栈: #0 SessionManager::evictExpired at session_manager.cpp:118' },
        ],
        gdbSnapshot: {
          signal: 'SIGSEGV (Segmentation fault)',
          processName: 'storage_server',
          pid: 4182,
          threadSummary: 'Thread 4 (Thread 0x7f8821ffb700 "hb-sweeper") received signal SIGSEGV',
          backtrace: [
            '#0  0x000055a1c4209b1c in SessionManager::evictExpired (this=0x7f88140092a0, now_ms=1765545172401) at src/network/session_manager.cpp:118',
            '#1  0x000055a1c4208e44 in HeartbeatWorker::runSweepTick (this=0x7f8814008100) at src/network/heartbeat_worker.cpp:74',
            '#2  0x00007f8832119ea5 in start_thread () from /lib64/libpthread.so.0',
          ],
          locals: {
            'evicted': '1',
            'it._M_node': '0x7f880c014f80 (freed memory)',
            'sessions_.size()': '128',
          },
        },
        judge: {
          title: 'T 版本复现与 GDB 快照',
          verdict: '已稳定复现原始 SIGSEGV',
          confidenceNote: '栈帧命中 SessionManager::evictExpired:118',
          summary: 'gdb-cli 捕获到 sessions_.erase(it) 后迭代器失效解引用崩溃，复现证据已归档。',
          kbReferences: [],
          recommendations: ['修改 session_manager 相关源码并增量重编验证'],
        },
      },
    ],
  };

  stages.build_and_fix = {
    stageKey: 'build_and_fix',
    status: 'WAITING_HUMAN',
    gateMode: gates.build_and_fix,
    currentAttempt: 1,
    attempts: [
      {
        attempt: 1,
        status: 'WAITING_HUMAN',
        startedAt: '2026-12-12 21:13:20',
        durationLabel: '7m 21s',
        runnerNode: 'node-build-02',
        isColdBuild: false,
        patchContent: SAMPLE_FIX_PATCH_SESSION,
        workspaceHold: {
          held: true,
          nodeHost: 'builder-xeon-02.internal',
          containerId: 'af_cpp_8901_a1',
          workspacePath: '/var/lib/autofix/workspaces/RUN-2026-1042/src',
          buildDir: '/var/lib/autofix/workspaces/RUN-2026-1042/build',
        },
        logs: [
          { id: '1', ts: '21:13:22', level: 'INFO', text: '[build] node-build-02 复用预热工作区与 ccache 卷' },
          { id: '2', ts: '21:18:10', level: 'MAKE', text: '[build] 检测到 CMakeCache.txt，执行增量 make -j4 storage_server' },
          { id: '3', ts: '21:18:45', level: 'INFO', text: '[ai-agent] 修改 session_manager.h / session_manager.cpp / heartbeat_worker.cpp' },
          { id: '4', ts: '21:19:02', level: 'MAKE', text: '[verify] 仅改既有 .h/.cpp -> 跳过 cmake，增量 make 完成 (1m12s)' },
          { id: '5', ts: '21:20:40', level: 'INFO', text: '[verify] 重跑复现压测 500 会话无崩溃 (exit_code=0)' },
          { id: '6', ts: '21:20:41', level: 'HUMAN', text: '[gate] 当前步骤需人工审批确认' },
        ],
        judge: {
          title: '修复补丁与编译复核',
          verdict: '3 个文件的修改已通过增量编译与原始压测复核',
          confidenceNote: '跳过 cmake，增量 make 通过',
          summary: '修复 erase 迭代器失效问题并补充 HeartbeatWorker 空指针防护，重跑 T 版复现压测无 SIGSEGV。',
          kbReferences: [
            {
              kb: 'KB-1',
              refId: 'CASE-2026-0412',
              title: '连接池定时清理时 std::map erase 导致野指针迭代器自增',
              snippet: '采用标准关联容器安全删除惯用法。',
            },
          ],
          recommendations: ['审阅 3 个文件的变更后放行进入定向验证'],
        },
      },
    ],
  };

  return {
    id: 'RUN-2026-1042',
    ticketId: 'BUG-8901',
    title: '心跳超时清理会话时偶发 SIGSEGV 崩溃',
    repoKey: 'core-storage-engine',
    repoUrl: 'https://git.internal.local/upstream/core-storage-engine.git',
    forkRepoUrl: 'https://git.internal.local/autofix-bot/core-storage-engine.git',
    baseBranch: 'main',
    forkBranch: 'ai-fix/BUG-8901',
    tVersion: 'T-20261212-01',
    deploymentTopology: 'distributed-3node-ha',
    moduleHint: 'src/network/session_manager',
    description: '三节点 HA 集群在节点网络抖动导致批量心跳超时时，storage_server 进程偶发段错误退出。',
    errorExcerpt: 'SIGSEGV in SessionManager::evictExpired(uint64_t) at session_manager.cpp:118',
    creatorId: 'emp-1024',
    creatorName: '张工',
    scenario: 'A_SMOOTH',
    status: 'WAITING_HUMAN',
    currentStage: 'build_and_fix',
    showExtensionStages: false,
    policySnapshot: gates,
    stages,
    humanActions: [
      {
        id: 'act-1',
        stageKey: 'intake',
        attempt: 1,
        operatorId: 'system',
        operatorName: '自动策略',
        operatorRole: 'admin',
        actionType: 'APPROVE',
        comment: '自动通过，进入环境复现',
        createdAt: '2026-12-12 21:10:05',
      },
    ],
    createdAt: '2026-12-12 21:10:00',
    updatedAt: '2026-12-12 21:20:41',
  };
}

function createRun2(): PipelineRun {
  const gates: Record<StageKey, GateMode> = {
    ...DEFAULT_STAGE_GATES,
    build_and_fix: 'AUTO',
    jenkins_full_ci: 'MANUAL',
  };
  const stages = buildEmptyStages(gates);

  stages.intake = {
    stageKey: 'intake',
    status: 'PASSED',
    gateMode: 'AUTO',
    currentAttempt: 1,
    attempts: [
      {
        attempt: 1,
        status: 'PASSED',
        startedAt: '2026-12-12 14:00:00',
        finishedAt: '2026-12-12 14:00:04',
        durationLabel: '4s',
        runnerNode: 'node-ctrl-01',
        logs: [{ id: '1', ts: '14:00:02', level: 'INFO', text: '[intake] 工单 BUG-8819 已受理，T 版本 T-20261211-04' }],
      },
    ],
  };

  stages.reproduce_t_version = {
    stageKey: 'reproduce_t_version',
    status: 'PASSED',
    gateMode: 'AUTO',
    currentAttempt: 1,
    attempts: [
      {
        attempt: 1,
        status: 'PASSED',
        startedAt: '2026-12-12 14:00:05',
        finishedAt: '2026-12-12 14:03:12',
        durationLabel: '3m 07s',
        runnerNode: 'node-build-03',
        logs: [{ id: '1', ts: '14:03:10', level: 'ERROR', text: '[t-repro] 事务回滚并发压测复现锁等待超时死锁 (exit_code=124)' }],
      },
    ],
  };

  stages.build_and_fix = {
    stageKey: 'build_and_fix',
    status: 'PASSED',
    gateMode: 'AUTO',
    currentAttempt: 1,
    attempts: [
      {
        attempt: 1,
        status: 'PASSED',
        startedAt: '2026-12-12 14:03:15',
        finishedAt: '2026-12-12 14:16:40',
        durationLabel: '13m 25s',
        runnerNode: 'node-build-03',
        patchContent: SAMPLE_FIX_PATCH_TXN,
        logs: [
          { id: '1', ts: '14:15:20', level: 'MAKE', text: '[verify] 增量 make -j4 成功，事务回滚死锁复现脚本通过' },
        ],
      },
    ],
  };

  stages.targeted_check = {
    stageKey: 'targeted_check',
    status: 'PASSED',
    gateMode: 'AUTO',
    currentAttempt: 1,
    attempts: [
      {
        attempt: 1,
        status: 'PASSED',
        startedAt: '2026-12-12 14:16:42',
        finishedAt: '2026-12-12 14:24:11',
        durationLabel: '7m 29s',
        runnerNode: 'node-build-03',
        targetedCheckCommand: 'make storage_unit_check SUITE=cases/distributed-3node-ha/txn_rollback',
        targetedCases: [
          { name: 'TxnRollbackBasicTest', suitePath: 'cases/distributed-3node-ha/txn_rollback', matchedBy: 'rg "rollbackEntry|lock_table"', status: 'PASS', durationSec: 42 },
          { name: 'TxnConcurrentAbortTest', suitePath: 'cases/distributed-3node-ha/txn_rollback', matchedBy: '部署形态子目录映射', status: 'PASS', durationSec: 118 },
        ],
        logs: [
          { id: '1', ts: '14:17:01', level: 'INFO', text: '[targeted] 部署形态=distributed-3node-ha，rg 筛选命中 2 组强相关用例' },
          { id: '2', ts: '14:24:11', level: 'MAKE', text: '[targeted] make storage_unit_check 执行通过 (2/2 PASS)' },
        ],
      },
    ],
  };

  stages.jenkins_full_ci = {
    stageKey: 'jenkins_full_ci',
    status: 'WAITING_HUMAN',
    gateMode: 'MANUAL',
    currentAttempt: 1,
    attempts: [
      {
        attempt: 1,
        status: 'WAITING_HUMAN',
        startedAt: '2026-12-12 14:24:15',
        durationLabel: '5h 54m',
        runnerNode: 'jenkins-ci-cluster',
        logs: [
          { id: '1', ts: '14:24:18', level: 'CI', text: '[jenkins] 已推送 commit 到 Fork 分支 ai-check/BUG-8819，触发 Jenkins #4512' },
          { id: '2', ts: '14:24:19', level: 'INFO', text: '[scheduler] 编译节点 node-build-03 槽位已释放，周期轮询运行状态' },
          { id: '3', ts: '20:18:40', level: 'CI', text: '[jenkins] 全量回归完成，拉取基线 (upstream/main) vs MR (fork/ai-check/BUG-8819) diffs' },
          { id: '4', ts: '20:18:48', level: 'ERROR', text: '[ci-triage] 发现 3 项差异: 2 项用例抖动, 1 项代码回归 (TxnWaiterOrderTest)' },
        ],
        jenkinsInfo: {
          jobName: 'Storage-Full-Regression-6H',
          buildNumber: 4512,
          buildUrl: 'https://jenkins.internal.local/job/Storage-Full-Regression-6H/4512/',
          baselineBranch: 'upstream/main',
          mrForkBranch: 'fork/ai-check/BUG-8819',
          elapsedMinutes: 354,
          estimatedTotalMinutes: 360,
          pollIntervalMinutes: 15,
          nextPollInMinutes: 0,
          buildSlotReleased: true,
          externalState: 'COMPLETED_DIFFS',
          diffCases: [
            {
              caseName: 'MetricsFlushTimerJitterTest',
              suite: 'observability/timers',
              baselineResult: 'PASS',
              mrResult: 'FAIL',
              verdict: 'FLAKY',
              kbMatch: 'KB-2 #FLAKY-109',
              diffSnippet: 'Expected flush_latency < 50ms, actual 54ms on shared CPU host',
              aiReason: 'KB-2 记录的高负载定时器抖动误报，与锁表改动无调用链关联。',
            },
            {
              caseName: 'GossipProbeTimeoutTest',
              suite: 'cluster/gossip',
              baselineResult: 'PASS',
              mrResult: 'FAIL',
              verdict: 'FLAKY',
              kbMatch: 'KB-2 #FLAKY-214',
              diffSnippet: 'UDP probe retry timeout 1200ms',
              aiReason: '偶发网络包重传超时，基线近期历史失败率 8%。',
            },
            {
              caseName: 'TxnWaiterOrderTest',
              suite: 'txn/lock_table',
              baselineResult: 'PASS',
              mrResult: 'FAIL',
              verdict: 'CODE_REGRESSION',
              diffSnippet: 'Assertion failed: waiter_ack_seq == expected_seq (got 2, expected 1) after shard_lock.unlock()',
              aiReason: 'MR 补丁提前释放 shard_lock 后再 notifyWaiters，并发事务插队导致唤醒顺序改变，属于真实回归。',
            },
          ],
        },
        judge: {
          title: 'Jenkins 全量对比与差异归因',
          verdict: '检测到 1 项 MR 真实回归（建议回退重修）',
          confidenceNote: '2 项命中 KB-2 误报库，1 项定位至 lock_table.cpp 提前解锁',
          summary: '点击「回退重修」可将提前解锁导致的并发唤醒顺序问题注入下一轮修复，增量重编约 5 分钟完成。',
          kbReferences: [
            {
              kb: 'KB-2',
              refId: 'FLAKY-109',
              title: '共享 CPU 节点统计定时器 50ms 阈值偶发超限',
              snippet: '非逻辑回归，可直接忽略。',
            },
          ],
          recommendations: ['点击「回退重修」触发编译修复第 2 轮'],
        },
      },
    ],
  };

  return {
    id: 'RUN-2026-1039',
    ticketId: 'BUG-8819',
    title: '高并发事务回滚导致锁表唤醒死锁',
    repoKey: 'core-storage-engine',
    repoUrl: 'https://git.internal.local/upstream/core-storage-engine.git',
    forkRepoUrl: 'https://git.internal.local/autofix-bot/core-storage-engine.git',
    baseBranch: 'main',
    forkBranch: 'ai-check/BUG-8819',
    tVersion: 'T-20261211-04',
    deploymentTopology: 'distributed-3node-ha',
    moduleHint: 'src/txn/lock_table',
    description: '多事务并发回滚并触发等待者唤醒时，持有 shard_lock 调用回调引发死锁。',
    errorExcerpt: 'Deadlock detected in TxnLockTable::rollbackEntry',
    creatorId: 'emp-2011',
    creatorName: '李工',
    scenario: 'C_JENKINS_REGRESSION',
    status: 'WAITING_HUMAN',
    currentStage: 'jenkins_full_ci',
    showExtensionStages: false,
    policySnapshot: gates,
    stages,
    humanActions: [],
    createdAt: '2026-12-12 14:00:00',
    updatedAt: '2026-12-12 20:18:50',
  };
}

function createRunRunningCi(): PipelineRun {
  const gates: Record<StageKey, GateMode> = { ...DEFAULT_STAGE_GATES, build_and_fix: 'AUTO' };
  const stages = buildEmptyStages(gates);

  for (const key of ['intake', 'reproduce_t_version', 'build_and_fix', 'targeted_check'] as StageKey[]) {
    stages[key] = {
      stageKey: key,
      status: 'PASSED',
      gateMode: gates[key],
      currentAttempt: 1,
      attempts: [
        {
          attempt: 1,
          status: 'PASSED',
          startedAt: '2026-12-12 17:10:00',
          finishedAt: '2026-12-12 17:32:00',
          durationLabel: key === 'build_and_fix' ? '11m 05s' : '4m 10s',
          runnerNode: 'node-build-03',
          patchContent: key === 'build_and_fix' ? SAMPLE_FIX_PATCH_SESSION : undefined,
          logs: [{ id: '1', ts: '17:30:00', level: 'INFO', text: `[${key}] 执行通过` }],
        },
      ],
    };
  }

  stages.jenkins_full_ci = {
    stageKey: 'jenkins_full_ci',
    status: 'RUNNING',
    gateMode: gates.jenkins_full_ci,
    currentAttempt: 1,
    attempts: [
      {
        attempt: 1,
        status: 'RUNNING',
        startedAt: '2026-12-12 17:32:05',
        durationLabel: '2h 15m',
        runnerNode: 'jenkins-ci-cluster',
        logs: [
          { id: '1', ts: '17:32:08', level: 'CI', text: '[jenkins] 推送 Fork 分支 ai-check/BUG-8840 并启动全量回归 #4518' },
          { id: '2', ts: '19:45:00', level: 'INFO', text: '[jenkins] 周期轮询状态：RUNNING (进度 38%)' },
        ],
        jenkinsInfo: {
          jobName: 'Storage-Full-Regression-6H',
          buildNumber: 4518,
          buildUrl: 'https://jenkins.internal.local/job/Storage-Full-Regression-6H/4518/',
          baselineBranch: 'upstream/main',
          mrForkBranch: 'fork/ai-check/BUG-8840',
          elapsedMinutes: 135,
          estimatedTotalMinutes: 360,
          pollIntervalMinutes: 15,
          nextPollInMinutes: 12,
          buildSlotReleased: true,
          externalState: 'RUNNING',
          diffCases: [],
        },
      },
    ],
  };

  return {
    id: 'RUN-2026-1040',
    ticketId: 'BUG-8840',
    title: 'Raft 日志压缩后 Follower 重连快照同步超时',
    repoKey: 'cluster-raft-gateway',
    repoUrl: 'https://git.internal.local/upstream/cluster-raft-gateway.git',
    forkRepoUrl: 'https://git.internal.local/autofix-bot/cluster-raft-gateway.git',
    baseBranch: 'release/v4.2',
    forkBranch: 'ai-check/BUG-8840',
    tVersion: 'T-20261212-02',
    deploymentTopology: 'multi-dc-raft',
    description: '多中心部署下 Follower 断网重连后触发全量快照同步偶发超时。',
    errorExcerpt: 'SnapshotSyncTimeout after 30000ms on follower node-2',
    creatorId: 'emp-1024',
    creatorName: '张工',
    scenario: 'A_SMOOTH',
    status: 'RUNNING',
    currentStage: 'jenkins_full_ci',
    showExtensionStages: false,
    policySnapshot: gates,
    stages,
    humanActions: [],
    createdAt: '2026-12-12 17:10:00',
    updatedAt: '2026-12-12 19:45:00',
  };
}

function createRunRejected(): PipelineRun {
  const gates: Record<StageKey, GateMode> = { ...DEFAULT_STAGE_GATES };
  const stages = buildEmptyStages(gates);

  stages.intake = {
    stageKey: 'intake',
    status: 'PASSED',
    gateMode: 'AUTO',
    currentAttempt: 1,
    attempts: [
      {
        attempt: 1,
        status: 'PASSED',
        startedAt: '2026-12-12 10:00:00',
        finishedAt: '2026-12-12 10:00:03',
        durationLabel: '3s',
        runnerNode: 'node-ctrl-01',
        logs: [{ id: '1', ts: '10:00:02', level: 'INFO', text: '[intake] 工单 BUG-8768 已受理' }],
      },
    ],
  };

  stages.reproduce_t_version = {
    stageKey: 'reproduce_t_version',
    status: 'PASSED',
    gateMode: 'AUTO',
    currentAttempt: 1,
    attempts: [
      {
        attempt: 1,
        status: 'PASSED',
        startedAt: '2026-12-12 10:00:05',
        finishedAt: '2026-12-12 10:03:20',
        durationLabel: '3m 15s',
        runnerNode: 'node-build-02',
        logs: [{ id: '1', ts: '10:03:18', level: 'ERROR', text: '[t-repro] 复现内存泄漏告警 (exit_code=1)' }],
      },
    ],
  };

  stages.build_and_fix = {
    stageKey: 'build_and_fix',
    status: 'REJECTED',
    gateMode: 'MANUAL',
    currentAttempt: 1,
    attempts: [
      {
        attempt: 1,
        status: 'REJECTED',
        startedAt: '2026-12-12 10:03:25',
        finishedAt: '2026-12-12 10:25:10',
        durationLabel: '10m 40s',
        runnerNode: 'node-build-02',
        patchContent: SAMPLE_FIX_PATCH_TXN,
        humanFeedback: '当前修改只绕过了表层引用计数，未解决异步回调持有裸指针问题，已驳回。',
        logs: [
          { id: '1', ts: '10:14:00', level: 'MAKE', text: '[verify] 编译通过，等待人工审批' },
          { id: '2', ts: '10:25:10', level: 'HUMAN', text: '[reject] 审批人驳回：方案未解决根因，请重新评估' },
        ],
      },
    ],
  };

  return {
    id: 'RUN-2026-1036',
    ticketId: 'BUG-8768',
    title: '异步 IO 回调队列退出时引用计数泄漏',
    repoKey: 'core-storage-engine',
    repoUrl: 'https://git.internal.local/upstream/core-storage-engine.git',
    forkRepoUrl: 'https://git.internal.local/autofix-bot/core-storage-engine.git',
    baseBranch: 'main',
    forkBranch: 'ai-fix/BUG-8768',
    tVersion: 'T-20261210-05',
    deploymentTopology: 'standalone-single',
    description: '优雅停机时 IO 回调对象未释放导致 ASan 报内存泄漏。',
    errorExcerpt: 'Direct leak of 4096 byte(s) in AsyncIoContext::submit',
    creatorId: 'emp-2011',
    creatorName: '李工',
    scenario: 'A_SMOOTH',
    status: 'REJECTED',
    currentStage: 'build_and_fix',
    showExtensionStages: false,
    policySnapshot: gates,
    stages,
    humanActions: [
      {
        id: 'act-201',
        stageKey: 'build_and_fix',
        attempt: 1,
        operatorId: 'emp-0888',
        operatorName: '陈工',
        operatorRole: 'reviewer',
        actionType: 'REJECT_WITH_FEEDBACK',
        comment: '当前修改只绕过了表层引用计数，未解决异步回调持有裸指针问题，已驳回。',
        createdAt: '2026-12-12 10:25:10',
      },
    ],
    createdAt: '2026-12-12 10:00:00',
    updatedAt: '2026-12-12 10:25:10',
  };
}

function createRunCompleted(): PipelineRun {
  const gates: Record<StageKey, GateMode> = { ...DEFAULT_STAGE_GATES };
  const stages = buildEmptyStages(gates);

  const passedKeys: StageKey[] = [
    'intake',
    'reproduce_t_version',
    'build_and_fix',
    'targeted_check',
    'jenkins_full_ci',
    'create_mr',
  ];

  for (const key of passedKeys) {
    stages[key] = {
      stageKey: key,
      status: 'PASSED',
      gateMode: gates[key],
      currentAttempt: 1,
      attempts: [
        {
          attempt: 1,
          status: 'PASSED',
          startedAt: '2026-12-12 08:10:00',
          finishedAt: '2026-12-12 14:35:00',
          durationLabel: key === 'jenkins_full_ci' ? '5h 42m' : '4m 15s',
          runnerNode: key === 'create_mr' ? 'node-ctrl-01' : 'node-build-02',
          patchContent: key === 'build_and_fix' ? SAMPLE_FIX_PATCH_SESSION : undefined,
          mrInfo:
            key === 'create_mr'
              ? {
                  mrNumber: 'PR #1284',
                  title: '[AutoFix][BUG-8790] 修复 Raft 快照安装期间日志索引越界',
                  upstreamTarget: 'upstream:release/v4.2',
                  forkSource: 'autofix-bot:ai-fix/BUG-8790',
                  url: 'https://git.internal.local/upstream/cluster-raft-gateway/pull/1284',
                  merged: false,
                  bodyMarkdown:
                    '### 缺陷复现\n- T 版本: `T-20261210-02`\n- 复现手段: T 版容器 + `gdb-cli`\n\n### 修复与验证\n- 定向检查: `make raft_reg_check` (4/4 PASS)\n- Jenkins 全量回归: 与 `release/v4.2` 基线零差异',
                }
              : undefined,
          logs: [
            { id: '1', ts: '09:00:00', level: 'INFO', text: `[${key}] 阶段执行并通过验证` },
          ],
        },
      ],
    };
  }

  stages.post_merge_sync = {
    stageKey: 'post_merge_sync',
    status: 'PENDING',
    gateMode: 'AUTO',
    currentAttempt: 1,
    attempts: [
      {
        attempt: 1,
        status: 'PENDING',
        startedAt: '2026-12-12 14:35:05',
        runnerNode: 'node-ctrl-01',
        logs: [
          { id: '1', ts: '14:35:05', level: 'INFO', text: '[post-merge] Draft PR #1284 已创建，待人工合入后自动同步知识库' },
        ],
      },
    ],
  };

  return {
    id: 'RUN-2026-1035',
    ticketId: 'BUG-8790',
    title: 'Raft 快照安装期间 log_index 越界断言失败',
    repoKey: 'cluster-raft-gateway',
    repoUrl: 'https://git.internal.local/upstream/cluster-raft-gateway.git',
    forkRepoUrl: 'https://git.internal.local/autofix-bot/cluster-raft-gateway.git',
    baseBranch: 'release/v4.2',
    forkBranch: 'ai-fix/BUG-8790',
    tVersion: 'T-20261210-02',
    deploymentTopology: 'multi-dc-raft',
    description: '多中心部署下主节点发送 InstallSnapshot RPC 时偶发断言崩溃。',
    errorExcerpt: 'Assertion failed: next_index >= snapshot_last_index',
    creatorId: 'emp-1024',
    creatorName: '张工',
    scenario: 'A_SMOOTH',
    status: 'COMPLETED',
    currentStage: 'create_mr',
    showExtensionStages: false,
    policySnapshot: gates,
    stages,
    humanActions: [
      {
        id: 'act-301',
        stageKey: 'create_mr',
        attempt: 1,
        operatorId: 'emp-0888',
        operatorName: '陈工',
        operatorRole: 'reviewer',
        actionType: 'APPROVE',
        comment: 'Jenkins 全量零差异，同意提交 Draft PR #1284',
        createdAt: '2026-12-12 14:34:50',
      },
    ],
    mrUrl: 'https://git.internal.local/upstream/cluster-raft-gateway/pull/1284',
    createdAt: '2026-12-12 08:10:00',
    updatedAt: '2026-12-12 14:35:05',
  };
}

export const INITIAL_RUNS: PipelineRun[] = [
  createRun1(),
  createRun2(),
  createRunRunningCi(),
  createRunRejected(),
  createRunCompleted(),
];
