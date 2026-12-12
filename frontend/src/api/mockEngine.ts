import {
  INITIAL_GLOBAL_POLICY,
  INITIAL_POLICIES,
  INITIAL_RUNS,
  INITIAL_RUNNER_NODES,
  SAMPLE_FIX_PATCH_SESSION,
  SAMPLE_FIX_PATCH_TXN,
} from '../data/seedData';
import {
  STAGE_DEFINITIONS,
  type AuthUser,
  type CreateRunPayload,
  type GateMode,
  type GlobalPipelinePolicy,
  type HumanActionType,
  type JenkinsDiffCase,
  type LogLine,
  type PipelineRun,
  type RepoPolicy,
  type RunnerNode,
  type StageAttempt,
  type StageExecution,
  type StageKey,
  type UserRole,
} from '../types/pipeline';
import { detectCmakeRequirement } from '../utils/cmakeDetector';

type Listener = () => void;

function nowTime(): string {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function nowDateTime(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day} ${nowTime()}`;
}

function makeLog(level: LogLine['level'], text: string): LogLine {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    ts: nowTime(),
    level,
    text,
  };
}

const CORE_STAGE_ORDER: StageKey[] = STAGE_DEFINITIONS.filter((s) => !s.isExtension).map((s) => s.key);
const ALL_STAGE_ORDER: StageKey[] = STAGE_DEFINITIONS.map((s) => s.key);

class MockPipelineEngine {
  private runs: PipelineRun[] = structuredClone(INITIAL_RUNS);
  private globalPolicy: GlobalPipelinePolicy = structuredClone(INITIAL_GLOBAL_POLICY);
  private policies: RepoPolicy[] = structuredClone(INITIAL_POLICIES);
  private nodes: RunnerNode[] = structuredClone(INITIAL_RUNNER_NODES);
  private currentUser: AuthUser = {
    id: 'emp-1024',
    employeeNo: 'E1024',
    name: '张工',
    role: 'reviewer',
  };
  private listeners = new Set<Listener>();
  private timers = new Map<string, number>();

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit() {
    for (const listener of this.listeners) {
      listener();
    }
  }

  getSnapshot() {
    return {
      runs: this.runs,
      globalPolicy: this.globalPolicy,
      policies: this.policies,
      nodes: this.nodes,
      currentUser: this.currentUser,
    };
  }

  setUserRole(role: UserRole) {
    const names: Record<UserRole, string> = {
      viewer: '王工 (viewer)',
      reviewer: '张工 (reviewer)',
      admin: '陈工 (admin)',
    };
    this.currentUser = {
      ...this.currentUser,
      role,
      name: names[role],
    };
    this.emit();
  }

  private clearRunTimer(runId: string) {
    const timer = this.timers.get(runId);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      this.timers.delete(runId);
    }
  }

  private updateRun(runId: string, updater: (run: PipelineRun) => PipelineRun) {
    this.runs = this.runs.map((run) => (run.id === runId ? updater(structuredClone(run)) : run));
    this.emit();
  }

  private getRun(runId: string): PipelineRun | undefined {
    return this.runs.find((r) => r.id === runId);
  }

  private getNextStage(run: PipelineRun, current: StageKey): StageKey | null {
    const order = run.showExtensionStages ? ALL_STAGE_ORDER : CORE_STAGE_ORDER;
    const idx = order.indexOf(current);
    if (idx === -1 || idx + 1 >= order.length) return null;
    return order[idx + 1];
  }

  createRun(payload: CreateRunPayload): PipelineRun {
    const policy = this.policies.find((p) => p.repoKey === payload.repoKey) ?? this.policies[0];
    const id = `RUN-2026-${1043 + this.runs.length}`;
    const gates: Record<StageKey, GateMode> = { ...payload.stageGates };
    const stages = {} as Record<StageKey, StageExecution>;

    for (const def of STAGE_DEFINITIONS) {
      stages[def.key] = {
        stageKey: def.key,
        status: 'PENDING',
        gateMode: gates[def.key] ?? 'MANUAL',
        currentAttempt: 0,
        attempts: [],
      };
    }

    const newRun: PipelineRun = {
      id,
      ticketId: payload.ticketId.trim() || `BUG-${9000 + this.runs.length}`,
      title: payload.title.trim(),
      repoKey: policy.repoKey,
      repoUrl: policy.repoUrl,
      forkRepoUrl: policy.forkRepoUrl,
      baseBranch: payload.baseBranch.trim() || policy.defaultBaseBranch,
      forkBranch: `ai-check/${payload.ticketId.trim() || 'ticket'}`,
      tVersion: payload.tVersion.trim() || 'T-20261213-01',
      deploymentTopology: payload.deploymentTopology || policy.defaultDeploymentTopology,
      moduleHint: payload.moduleHint?.trim() || undefined,
      description: payload.description.trim(),
      errorExcerpt: payload.errorExcerpt.trim(),
      creatorId: this.currentUser.id,
      creatorName: this.currentUser.name,
      scenario: payload.scenario,
      status: 'RUNNING',
      currentStage: 'intake',
      showExtensionStages: payload.showExtensionStages,
      policySnapshot: gates,
      stages,
      humanActions: [],
      createdAt: nowDateTime(),
      updatedAt: nowDateTime(),
    };

    this.runs = [newRun, ...this.runs];
    this.emit();
    this.startStage(id, 'intake');
    return newRun;
  }

  toggleRunStageGate(runId: string, stageKey: StageKey) {
    this.updateRun(runId, (run) => {
      const st = run.stages[stageKey];
      if (!st || st.status === 'PASSED' || st.status === 'ABORTED') return run;
      const nextMode: GateMode = st.gateMode === 'AUTO' ? 'MANUAL' : 'AUTO';
      st.gateMode = nextMode;
      run.policySnapshot[stageKey] = nextMode;
      run.humanActions.unshift({
        id: `act-${Date.now()}`,
        stageKey,
        attempt: Math.max(1, st.currentAttempt),
        operatorId: this.currentUser.id,
        operatorName: this.currentUser.name,
        operatorRole: this.currentUser.role,
        actionType: 'TOGGLE_GATE',
        comment: `切换检查点模式为 ${nextMode === 'AUTO' ? '自动通过' : '人工审批'}`,
        createdAt: nowDateTime(),
      });
      run.updatedAt = nowDateTime();
      return run;
    });
  }

  toggleExtensionStages(runId: string, enabled: boolean) {
    this.updateRun(runId, (run) => {
      run.showExtensionStages = enabled;
      run.updatedAt = nowDateTime();
      return run;
    });
  }

  updateGlobalPolicy(updated: GlobalPipelinePolicy) {
    this.globalPolicy = {
      ...structuredClone(updated),
      updatedBy: this.currentUser.name,
      updatedAt: nowDateTime(),
    };
    this.emit();
  }

  updateRepoPolicy(updated: RepoPolicy) {
    this.policies = this.policies.map((p) =>
      p.repoKey === updated.repoKey ? structuredClone(updated) : p,
    );
    this.emit();
  }

  updateRunnerNode(
    nodeId: string,
    patch: Partial<Pick<RunnerNode, 'maxConcurrency' | 'makeJobsCap' | 'queues' | 'status'>>,
  ) {
    this.nodes = this.nodes.map((n) =>
      n.nodeId === nodeId ? { ...n, ...patch, lastHeartbeat: '刚刚' } : n,
    );
    this.emit();
  }

  private startStage(runId: string, stageKey: StageKey, options: { humanFeedback?: string; holdWorkspace?: boolean; forceSuccess?: boolean } = {}) {
    this.clearRunTimer(runId);
    const runSnap = this.getRun(runId);
    if (!runSnap) return;

    const stage = runSnap.stages[stageKey];
    const nextAttemptNum = stage.currentAttempt + 1;
    const isCold = stageKey === 'build_and_fix' && nextAttemptNum === 1;

    const initialAttempt: StageAttempt = {
      attempt: nextAttemptNum,
      status: 'RUNNING',
      startedAt: nowDateTime(),
      runnerNode: stageKey === 'intake' || stageKey === 'create_mr' || stageKey === 'post_merge_sync' ? 'node-ctrl-01' : 'node-build-03',
      isColdBuild: isCold,
      humanFeedback: options.humanFeedback,
      workspaceHold:
        stageKey === 'build_and_fix'
          ? {
              held: Boolean(options.holdWorkspace),
              nodeHost: 'builder-xeon-03.internal',
              containerId: `af_cpp_${runSnap.ticketId}_a${nextAttemptNum}`,
              workspacePath: `/var/lib/autofix/workspaces/${runSnap.id}/src`,
              buildDir: `/var/lib/autofix/workspaces/${runSnap.id}/build`,
            }
          : undefined,
      logs: [
        makeLog(
          'INFO',
          `[${stageKey}] 启动第 ${nextAttemptNum} 轮执行${options.humanFeedback ? `（携带人工指令：${options.humanFeedback}）` : ''}`,
        ),
      ],
    };

    this.updateRun(runId, (run) => {
      run.currentStage = stageKey;
      run.status = 'RUNNING';
      run.stages[stageKey].status = 'RUNNING';
      run.stages[stageKey].currentAttempt = nextAttemptNum;
      run.stages[stageKey].attempts.push(initialAttempt);
      run.updatedAt = nowDateTime();
      return run;
    });

    const scriptLines = this.buildStageScript(runSnap, stageKey, nextAttemptNum, options);
    let stepIdx = 0;

    const tick = () => {
      const latest = this.getRun(runId);
      if (!latest || latest.status === 'ABORTED') return;
      const curAttempt = latest.stages[stageKey].attempts.find((a) => a.attempt === nextAttemptNum);
      if (!curAttempt || curAttempt.status !== 'RUNNING') return;

      if (stepIdx < scriptLines.length) {
        const lineSpec = scriptLines[stepIdx++];
        this.updateRun(runId, (run) => {
          const att = run.stages[stageKey].attempts.find((a) => a.attempt === nextAttemptNum);
          if (att) att.logs.push(makeLog(lineSpec.level, lineSpec.text));
          run.updatedAt = nowDateTime();
          return run;
        });

        // For B_AI_DRIFT_STEER on build_and_fix attempt 1 without feedback: intentionally pause in a drifting state so human can test INTERVENE_STEER
        if (
          latest.scenario === 'B_AI_DRIFT_STEER' &&
          stageKey === 'build_and_fix' &&
          nextAttemptNum === 1 &&
          !options.humanFeedback &&
          stepIdx === scriptLines.length
        ) {
          this.updateRun(runId, (run) => {
            const att = run.stages[stageKey].attempts.find((a) => a.attempt === nextAttemptNum);
            if (att) {
              att.logs.push(
                makeLog('WARN', '[ai-agent] 正在反复尝试修改 cmake 编译选项并排查无关模块 config_parser.cpp (疑似方向跑偏，可点击下方「打断并注入人工思路」)...'),
              );
            }
            return run;
          });
          return;
        }

        const handle = window.setTimeout(tick, 650);
        this.timers.set(runId, handle);
      } else {
        this.completeStageExecution(runId, stageKey, nextAttemptNum, options);
      }
    };

    const handle = window.setTimeout(tick, 550);
    this.timers.set(runId, handle);
  }

  private buildStageScript(
    run: PipelineRun,
    stageKey: StageKey,
    attemptNum: number,
    options: { humanFeedback?: string; forceSuccess?: boolean },
  ): { level: LogLine['level']; text: string }[] {
    switch (stageKey) {
      case 'intake':
        return [
          { level: 'INFO', text: `[intake] 校验字段: T=${run.tVersion}, 分支=${run.baseBranch}, 部署形态=${run.deploymentTopology}` },
          { level: 'INFO', text: '[intake] FastGPT KB-1 检索完成，已生成 issue_spec.json' },
        ];
      case 'reproduce_t_version':
        return [
          { level: 'INFO', text: `[t-repro] 弹性节点拉起 T 版本容器 ${run.tVersion} (~3min 快部署)...` },
          { level: 'ERROR', text: `[t-repro] 稳定复现工单报错: ${run.errorExcerpt || 'process exited non-zero'}` },
          { level: 'GDB', text: '[gdb-cli] 附加容器进程捕获栈帧与本地变量快照 (exit_code=139)' },
        ];
      case 'build_and_fix':
        if (run.scenario === 'B_AI_DRIFT_STEER' && attemptNum === 1 && !options.humanFeedback) {
          return [
            { level: 'INFO', text: '[build] 冷构建首次初始化: cmake + make -j4 + make install (ccache 启用)...' },
            { level: 'MAKE', text: '[build] 编译基线通过 (耗时模拟压缩)' },
            { level: 'WARN', text: '[ai-agent] 未聚焦工单关键栈帧，误入 src/config/config_parser.cpp 进行盲目加日志...' },
          ];
        }
        return [
          {
            level: 'MAKE',
            text:
              attemptNum === 1
                ? '[build] 首次构建完成 (cmake + make -j4, ccache 缓存写入)'
                : '[build] 检测到保留的 build 目录，仅改 .cpp 文件 -> 跳过 cmake，增量 make -j4 (~5min 级别)',
          },
          {
            level: 'INFO',
            text: options.humanFeedback
              ? `[ai-agent] 已注入人工最高优先级提示：「${options.humanFeedback}」，精准收敛修改方案`
              : '[ai-agent] 宿主机 AI Agent 定位根因并生成 fix.patch',
          },
          { level: 'MAKE', text: '[verify] 增量重编通过 (0 errors, 0 warnings)，原始问题复现脚本转绿 (exit_code=0)' },
        ];
      case 'targeted_check':
        return [
          { level: 'INFO', text: `[targeted] 按部署形态 ${run.deploymentTopology} 在用例仓子目录执行 rg 关键字匹配` },
          { level: 'MAKE', text: '[targeted] 在编译目录直接执行 make storage_unit_check ...' },
          { level: 'INFO', text: '[targeted] 定向测试 3/3 全部 PASS' },
        ];
      case 'jenkins_full_ci':
        return [
          { level: 'CI', text: `[jenkins] 推送分支 ai-check/${run.ticketId} 至 Fork 仓 (${run.forkRepoUrl})` },
          { level: 'CI', text: '[jenkins] 触发外部 Jenkins 全量流水线，传入 repo_url + branch' },
          { level: 'INFO', text: '[scheduler] 编译节点槽位已释放，进入低频轮询等待结果' },
        ];
      case 'create_mr':
        return [
          { level: 'INFO', text: `[git] 推送正式分支 ai-fix/${run.ticketId} 至 Fork 仓并清理临时分支` },
          { level: 'INFO', text: `[git] 调用 GitHub 风格 API 向 ${run.baseBranch} 提交 Draft PR，绝不自动合入` },
        ];
      case 'post_merge_sync':
        return [
          { level: 'INFO', text: '[post-merge] 检测到 MR 已合入，正在调用 FastGPT app_kb_ingest 浓缩经验写入 KB-1...' },
        ];
      case 'ai_code_review':
        return [
          { level: 'CI', text: '[review-skill] 拉取最新提交并 cherry-pick MR，启动独立 AI 检视...' },
          { level: 'INFO', text: '[review-skill] 检视完成，已通过 GitHub API 与 IM Bot 推送检视意见' },
        ];
      case 'ticket_auto_fill':
        return [
          { level: 'INFO', text: '[ticket-fill] 自动回填问题单「问题归属」「根因分析」「修改影响」字段完成' },
        ];
    }
  }

  private completeStageExecution(
    runId: string,
    stageKey: StageKey,
    attemptNum: number,
    options: { forceSuccess?: boolean } = {},
  ) {
    const runSnap = this.getRun(runId);
    if (!runSnap) return;

    // External Jenkins CI stays RUNNING while polling; post_merge_sync finishes MR creation as COMPLETED
    if (stageKey === 'jenkins_full_ci') {
      this.updateRun(runId, (run) => {
        const stage = run.stages[stageKey];
        const att = stage.attempts.find((a) => a.attempt === attemptNum);
        if (att) {
          att.status = 'RUNNING';
          att.jenkinsInfo = {
            jobName: 'Storage-Full-Regression-6H',
            buildNumber: 4600 + attemptNum,
            buildUrl: `https://jenkins.internal.local/job/Storage-Full-Regression-6H/${4600 + attemptNum}/`,
            baselineBranch: `upstream/${run.baseBranch}`,
            mrForkBranch: `fork/ai-check/${run.ticketId}`,
            elapsedMinutes: 15,
            estimatedTotalMinutes: 360,
            pollIntervalMinutes: 15,
            nextPollInMinutes: 15,
            buildSlotReleased: true,
            externalState: 'RUNNING',
            diffCases: [],
          };
        }
        stage.status = 'RUNNING';
        run.status = 'RUNNING';
        run.updatedAt = nowDateTime();
        return run;
      });
      return;
    }

    if (stageKey === 'post_merge_sync') {
      this.updateRun(runId, (run) => {
        const stage = run.stages[stageKey];
        const att = stage.attempts.find((a) => a.attempt === attemptNum);
        if (att) {
          att.status = 'PENDING';
        }
        stage.status = 'PENDING';
        run.status = 'COMPLETED';
        run.updatedAt = nowDateTime();
        return run;
      });
      return;
    }

    this.updateRun(runId, (run) => {
      const stage = run.stages[stageKey];
      const att = stage.attempts.find((a) => a.attempt === attemptNum);
      if (!att) return run;

      // Populate stage artifacts
      if (stageKey === 'build_and_fix') {
        att.patchContent = run.scenario === 'C_JENKINS_REGRESSION' && !options.forceSuccess ? SAMPLE_FIX_PATCH_TXN : SAMPLE_FIX_PATCH_SESSION;
        att.judge = {
          title: '修复补丁与增量编译复核',
          verdict: '原始复现脚本已转绿',
          confidenceNote: '已验证编译通过与问题解决',
          summary: '修复代码仅触及业务源码，满足增量编译规则与零测试作弊边界。',
          kbReferences: [],
          recommendations: ['建议确认业务语义后进入定向 make ***check'],
        };
      } else if (stageKey === 'reproduce_t_version') {
        att.gdbSnapshot = {
          signal: 'SIGSEGV',
          processName: 'storage_server',
          pid: 5120,
          threadSummary: 'Thread 3 "worker-loop" crashed inside target routine',
          backtrace: [
            '#0 0x000055a1c4209b1c in SessionManager::evictExpired at src/network/session_manager.cpp:118',
            '#1 0x000055a1c4208e44 in HeartbeatWorker::runSweepTick at src/network/heartbeat_worker.cpp:74',
          ],
          locals: { 'sessions_.size()': '64', 'expired_count': '1' },
        };
      } else if (stageKey === 'targeted_check') {
        att.targetedCheckCommand = `make storage_unit_check SUITE=cases/${run.deploymentTopology}`;
        att.targetedCases = [
          { name: 'SessionSweepStressTest', suitePath: `cases/${run.deploymentTopology}/network`, matchedBy: 'rg 关键字匹配', status: 'PASS', durationSec: 54 },
          { name: 'ClusterHeartbeatHaTest', suitePath: `cases/${run.deploymentTopology}/ha`, matchedBy: '部署形态目录映射', status: 'PASS', durationSec: 88 },
        ];
      } else if (stageKey === 'create_mr') {
        const mrUrl = `https://git.internal.local/upstream/${run.repoKey}/pull/1290`;
        run.mrUrl = mrUrl;
        att.mrInfo = {
          mrNumber: 'PR #1290',
          title: `[AutoFix][${run.ticketId}] ${run.title}`,
          upstreamTarget: `upstream:${run.baseBranch}`,
          forkSource: `autofix-bot:ai-fix/${run.ticketId}`,
          url: mrUrl,
          merged: false,
          bodyMarkdown: `### 自动复现与修复摘要\n- T 版本: \`${run.tVersion}\`\n- 部署形态: \`${run.deploymentTopology}\`\n- 定向测试: \`make ***check\` 全部通过\n- Jenkins 全量对比: 基线与 Fork 分支无回归差异`,
        };
      }

      const gate = stage.gateMode;
      if (gate === 'MANUAL') {
        att.status = 'WAITING_HUMAN';
        stage.status = 'WAITING_HUMAN';
        run.status = 'WAITING_HUMAN';
        att.logs.push(makeLog('HUMAN', `[gate] 当前步骤需人工审批确认`));
      } else {
        att.status = 'PASSED';
        att.finishedAt = nowDateTime();
        att.durationLabel = '18s';
        stage.status = 'PASSED';
        att.logs.push(makeLog('INFO', `[gate] 检查点配置为自动通过，继续执行下一步`));
        run.humanActions.unshift({
          id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          stageKey,
          attempt: attemptNum,
          operatorId: 'system',
          operatorName: '自动策略',
          operatorRole: 'admin',
          actionType: 'APPROVE',
          comment: '检查点为自动模式，已自动放行',
          createdAt: nowDateTime(),
        });
      }
      run.updatedAt = nowDateTime();
      return run;
    });

    const refreshed = this.getRun(runId);
    if (refreshed && refreshed.stages[stageKey].status === 'PASSED') {
      const next = this.getNextStage(refreshed, stageKey);
      if (next) {
        const handle = window.setTimeout(() => this.startStage(runId, next, options), 450);
        this.timers.set(runId, handle);
      } else {
        this.updateRun(runId, (run) => {
          run.status = 'COMPLETED';
          return run;
        });
      }
    }
  }

  fastForwardJenkins(runId: string, forceClean = false) {
    const snap = this.getRun(runId);
    if (!snap) return;
    const stage = snap.stages.jenkins_full_ci;
    const attemptNum = stage.currentAttempt;
    const isRegressionScenario = snap.scenario === 'C_JENKINS_REGRESSION' && !forceClean && attemptNum === 1;

    this.updateRun(runId, (run) => {
      const st = run.stages.jenkins_full_ci;
      const att = st.attempts.find((a) => a.attempt === attemptNum);
      if (!att) return run;

      const diffs: JenkinsDiffCase[] = isRegressionScenario
        ? [
            {
              caseName: 'MetricsFlushTimerJitterTest',
              suite: 'observability/timers',
              baselineResult: 'PASS',
              mrResult: 'FAIL',
              verdict: 'FLAKY',
              kbMatch: 'KB-2 #FLAKY-109',
              diffSnippet: 'Expected flush_latency < 50ms, actual 53ms',
              aiReason: 'KB-2 已知共享主机定时器抖动误报。',
            },
            {
              caseName: 'TxnWaiterOrderTest',
              suite: 'txn/lock_table',
              baselineResult: 'PASS',
              mrResult: 'FAIL',
              verdict: 'CODE_REGRESSION',
              diffSnippet: 'waiter_ack_seq mismatch after early unlock',
              aiReason: 'MR 修改导致并发唤醒顺序改变，属于真实代码回归。',
            },
          ]
        : [
            {
              caseName: 'MetricsFlushTimerJitterTest',
              suite: 'observability/timers',
              baselineResult: 'PASS',
              mrResult: 'FAIL',
              verdict: 'FLAKY',
              kbMatch: 'KB-2 #FLAKY-109',
              diffSnippet: 'Expected flush_latency < 50ms, actual 52ms',
              aiReason: '命中 KB-2 误报库，基线近期同样偶发失败，无真实回归。',
            },
          ];

      att.logs.push(
        makeLog('CI', '[jenkins] 模拟 6h 全量检查完成：基线与 Fork 分支对比已拉取'),
        makeLog(
          isRegressionScenario ? 'ERROR' : 'INFO',
          isRegressionScenario
            ? '[ci-triage] AI Diff 归因发现 1 项 CODE_REGRESSION，建议回退至 build_and_fix 重修'
            : '[ci-triage] AI Diff 归因确认仅 1 项 KB-2 已知抖动，无真实代码回归',
        ),
      );

      if (att.jenkinsInfo) {
        att.jenkinsInfo.elapsedMinutes = 360;
        att.jenkinsInfo.nextPollInMinutes = 0;
        att.jenkinsInfo.externalState = isRegressionScenario ? 'COMPLETED_DIFFS' : 'COMPLETED_CLEAN';
        att.jenkinsInfo.diffCases = diffs;
      }

      att.judge = {
        title: 'Jenkins 6h 全量对比归因',
        verdict: isRegressionScenario ? '存在 MR 回归差异，待人工决策或回退重修' : '零真实回归差异，可提交 Draft MR',
        confidenceNote: isRegressionScenario ? '1 项 CODE_REGRESSION / 1 项 FLAKY' : '仅命中 KB-2 误报',
        summary: isRegressionScenario
          ? '检测到业务回归用例失败，点击「回退至编译修复重修」可将差异注入第 2 轮修复。'
          : '全部核心功能用例与基线一致通过。',
        kbReferences: [
          {
            kb: 'KB-2',
            refId: 'FLAKY-109',
            title: '共享 CPU 节点统计定时器阈值抖动',
            snippet: '与本缺陷修改模块无交集。',
          },
        ],
        recommendations: isRegressionScenario ? ['回退至 build_and_fix 重修'] : ['放行并生成 Draft MR'],
      };

      if (isRegressionScenario || st.gateMode === 'MANUAL') {
        att.status = 'WAITING_HUMAN';
        st.status = 'WAITING_HUMAN';
        run.status = 'WAITING_HUMAN';
      } else {
        att.status = 'PASSED';
        att.finishedAt = nowDateTime();
        st.status = 'PASSED';
      }
      run.updatedAt = nowDateTime();
      return run;
    });

    const latest = this.getRun(runId);
    if (latest && latest.stages.jenkins_full_ci.status === 'PASSED') {
      const next = this.getNextStage(latest, 'jenkins_full_ci');
      if (next) {
        this.startStage(runId, next, { forceSuccess: true });
      }
    }
  }

  simulateMrMerged(runId: string) {
    this.updateRun(runId, (run) => {
      const mrAtt = run.stages.create_mr.attempts[run.stages.create_mr.attempts.length - 1];
      if (mrAtt?.mrInfo) {
        mrAtt.mrInfo.merged = true;
      }
      const st = run.stages.post_merge_sync;
      const att = st.attempts[st.attempts.length - 1];
      if (att) {
        att.logs.push(
          makeLog('INFO', '[post-merge] 收到 MR 合入事件，已提取最终人工合入 Diff'),
          makeLog('INFO', '[post-merge] FastGPT app_kb_ingest 已将根因与修复模式入库 KB-1'),
        );
        att.status = 'PASSED';
        att.finishedAt = nowDateTime();
        att.judge = {
          title: 'KB-1 知识库回流完成',
          verdict: '已入库 KB-1 #CASE-2026-NEW',
          confidenceNote: '闭环完成',
          summary: '最终合入 Diff 已脱敏浓缩并更新到历史修复知识库，供后续工单检索复用。',
          kbReferences: [],
          recommendations: [],
        };
      }
      st.status = 'PASSED';
      run.updatedAt = nowDateTime();
      return run;
    });

    const latest = this.getRun(runId);
    if (latest) {
      const next = this.getNextStage(latest, 'post_merge_sync');
      if (next) {
        this.startStage(runId, next);
      } else {
        this.updateRun(runId, (run) => {
          run.status = 'COMPLETED';
          return run;
        });
      }
    }
  }

  performHumanAction(
    runId: string,
    stageKey: StageKey,
    actionType: HumanActionType,
    payload: { comment?: string; patchContent?: string; holdWorkspace?: boolean } = {},
  ) {
    const snap = this.getRun(runId);
    if (!snap) return;
    const stage = snap.stages[stageKey];
    const attemptNum = Math.max(1, stage.currentAttempt);

    const recordAction = (run: PipelineRun, commentText: string) => {
      run.humanActions.unshift({
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        stageKey,
        attempt: attemptNum,
        operatorId: this.currentUser.id,
        operatorName: this.currentUser.name,
        operatorRole: this.currentUser.role,
        actionType,
        comment: commentText,
        createdAt: nowDateTime(),
      });
      run.updatedAt = nowDateTime();
    };

    if (actionType === 'ABORT') {
      this.clearRunTimer(runId);
      this.updateRun(runId, (run) => {
        const st = run.stages[stageKey];
        const att = st.attempts.find((a) => a.attempt === attemptNum);
        if (att) {
          att.status = 'ABORTED';
          att.finishedAt = nowDateTime();
          att.logs.push(makeLog('HUMAN', `[abort] 人工接管终止流水线: ${payload.comment || '转为线下手工处理'}`));
        }
        st.status = 'ABORTED';
        run.status = 'ABORTED';
        recordAction(run, payload.comment || '人工终止并释放编译槽位');
        return run;
      });
      return;
    }

    if (actionType === 'APPROVE') {
      this.updateRun(runId, (run) => {
        const st = run.stages[stageKey];
        const att = st.attempts.find((a) => a.attempt === attemptNum);
        if (att) {
          att.status = 'PASSED';
          att.finishedAt = nowDateTime();
          att.logs.push(makeLog('HUMAN', `[approve] ${this.currentUser.name} 审批通过，放行下一阶段`));
        }
        st.status = 'PASSED';
        recordAction(run, payload.comment || '人工审批放行');
        return run;
      });

      const refreshed = this.getRun(runId);
      if (refreshed) {
        const next = this.getNextStage(refreshed, stageKey);
        if (next) {
          this.startStage(runId, next, { forceSuccess: true });
        } else {
          this.updateRun(runId, (run) => {
            run.status = 'COMPLETED';
            return run;
          });
        }
      }
      return;
    }

    if (actionType === 'INTERVENE_STEER' || actionType === 'REJECT_WITH_FEEDBACK') {
      this.clearRunTimer(runId);
      const comment = payload.comment?.trim() || '按人工指定方向重新定位';
      this.updateRun(runId, (run) => {
        const st = run.stages[stageKey];
        const att = st.attempts.find((a) => a.attempt === attemptNum);
        if (att) {
          att.status = 'FAILED';
          att.finishedAt = nowDateTime();
          if (att.workspaceHold && payload.holdWorkspace) {
            att.workspaceHold.held = true;
          }
          att.logs.push(
            makeLog(
              'HUMAN',
              actionType === 'INTERVENE_STEER'
                ? `[intervene] 人工打断跑偏任务，注入高优先级提示: ${comment}`
                : `[reject] 检查点打回重修: ${comment}`,
            ),
          );
        }
        recordAction(run, comment);
        return run;
      });
      this.startStage(runId, stageKey, {
        humanFeedback: comment,
        holdWorkspace: payload.holdWorkspace,
        forceSuccess: true,
      });
      return;
    }

    if (actionType === 'ROLLBACK_TO_FIX') {
      this.clearRunTimer(runId);
      const comment = payload.comment?.trim() || 'Jenkins 全量对比发现 MR 回归差异，回退至 build_and_fix 重修';
      this.updateRun(runId, (run) => {
        const ciStage = run.stages.jenkins_full_ci;
        const ciAtt = ciStage.attempts.find((a) => a.attempt === attemptNum);
        if (ciAtt) {
          ciAtt.status = 'FAILED';
          ciAtt.finishedAt = nowDateTime();
          ciAtt.logs.push(makeLog('HUMAN', `[rollback] ${comment}`));
        }
        ciStage.status = 'FAILED';
        run.stages.targeted_check.status = 'PENDING';
        recordAction(run, comment);
        return run;
      });
      this.startStage(runId, 'build_and_fix', {
        humanFeedback: `Jenkins 回归修复提示：${comment}`,
        forceSuccess: true,
      });
      return;
    }

    if (actionType === 'OVERRIDE_PATCH' && payload.patchContent !== undefined) {
      const cmakeDecision = detectCmakeRequirement(payload.patchContent, { isColdBuild: false });
      this.updateRun(runId, (run) => {
        const st = run.stages.build_and_fix;
        const att = st.attempts.find((a) => a.attempt === st.currentAttempt);
        if (att) {
          att.patchContent = payload.patchContent;
          att.logs.push(
            makeLog('HUMAN', `[override] ${this.currentUser.name} 提交人工覆盖 Patch (${cmakeDecision.changedFiles.length} 个文件)`),
            makeLog(
              'MAKE',
              cmakeDecision.needCmake
                ? `[cmake-detector] ${cmakeDecision.reason} -> 重新执行 cmake + make -j4 (~${cmakeDecision.estimatedMinutes}m)`
                : `[cmake-detector] ${cmakeDecision.reason} -> 跳过 cmake，执行增量 make -j4 (~${cmakeDecision.estimatedMinutes}m)`,
            ),
            makeLog('INFO', '[verify] 人工覆盖补丁编译通过，原始复现问题已复核解决 (exit_code=0)'),
          );
          if (att.judge) {
            att.judge.verdict = '人工覆盖 Patch 已通过编译与问题复核';
            att.judge.summary = `已由 ${this.currentUser.name} 覆盖补丁并完成${cmakeDecision.needCmake ? '重跑 CMake + 增量编译' : '纯增量 make 编译'}与原始缺陷验证。`;
          }
        }
        recordAction(run, payload.comment || `人工覆盖 Patch（${cmakeDecision.needCmake ? '触发 CMake' : '纯增量 make'}）`);
        return run;
      });
    }
  }
}

export const mockEngine = new MockPipelineEngine();
