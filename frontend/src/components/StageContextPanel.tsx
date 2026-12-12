import {
  AlertTriangle,
  Bug,
  CheckCircle2,
  ChevronRight,
  Clock,
  ExternalLink,
  FastForward,
  GitMerge,
  GitPullRequest,
  ShieldAlert,
} from 'lucide-react';
import { getStageTitle, type PipelineRun, type StageAttempt, type StageKey } from '../types/pipeline';

interface StageContextPanelProps {
  run: PipelineRun;
  stageKey: StageKey;
  attempt?: StageAttempt;
  canAct: boolean;
  onFastForwardJenkins: () => void;
  onSimulateMrMerged: () => void;
}

export function StageContextPanel({
  run,
  stageKey,
  attempt,
  canAct,
  onFastForwardJenkins,
  onSimulateMrMerged,
}: StageContextPanelProps) {
  if (!attempt) {
    return (
      <div className="rounded-lg border border-dashed border-zinc-300 bg-white p-10 text-center text-xs text-zinc-500">
        当前步骤尚未执行，前置步骤完成后将自动调度。
      </div>
    );
  }

  if (stageKey === 'intake') {
    return (
      <div className="space-y-4">
        <div className="rounded-lg border border-zinc-200 bg-white p-4">
          <div className="text-xs font-medium text-zinc-500">问题描述与报错摘录</div>
          <p className="mt-2 text-[13px] leading-6 text-zinc-800">{run.description}</p>
          {run.errorExcerpt && (
            <pre className="mt-3 overflow-x-auto rounded-md border border-zinc-800 bg-zinc-950 p-3 font-mono text-xs text-rose-300">
              {run.errorExcerpt}
            </pre>
          )}
        </div>

        <div className="grid gap-3 rounded-lg border border-zinc-200 bg-white p-4 text-xs sm:grid-cols-2">
          <div>
            <div className="text-zinc-500">目标 T 版本</div>
            <div className="mt-0.5 font-mono font-medium text-zinc-900">{run.tVersion}</div>
          </div>
          <div>
            <div className="text-zinc-500">部署形态</div>
            <div className="mt-0.5 font-mono font-medium text-zinc-900">{run.deploymentTopology}</div>
          </div>
          <div>
            <div className="text-zinc-500">上游基线</div>
            <div className="mt-0.5 truncate font-mono text-zinc-700">
              {run.repoUrl} ({run.baseBranch})
            </div>
          </div>
          <div>
            <div className="text-zinc-500">Fork 推送分支</div>
            <div className="mt-0.5 truncate font-mono text-zinc-700">
              {run.forkRepoUrl} ({run.forkBranch})
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (stageKey === 'reproduce_t_version') {
    const gdb = attempt.gdbSnapshot;
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-3 text-zinc-600">
            <span>
              T 版本 <strong className="font-mono text-zinc-900">{run.tVersion}</strong>
            </span>
            <span className="text-zinc-300">·</span>
            <span>
              部署形态 <span className="font-mono text-zinc-800">{run.deploymentTopology}</span>
            </span>
            {attempt.runnerNode && (
              <>
                <span className="text-zinc-300">·</span>
                <span className="font-mono text-zinc-500">{attempt.runnerNode}</span>
              </>
            )}
          </div>
          {attempt.durationLabel && (
            <span className="font-mono text-zinc-500 tabular-nums">耗时 {attempt.durationLabel}</span>
          )}
        </div>

        {gdb ? (
          <div className="overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-100">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-900 px-4 py-2 text-xs">
              <div className="flex items-center gap-2 font-medium text-zinc-200">
                <Bug className="h-3.5 w-3.5 text-cyan-400" />
                <span>
                  gdb-cli 堆栈快照 · {gdb.processName} (PID {gdb.pid})
                </span>
              </div>
              <span className="rounded bg-rose-950/80 px-2 py-0.5 font-mono text-[11px] text-rose-300">
                {gdb.signal}
              </span>
            </div>
            <div className="space-y-3 p-4 font-mono text-xs">
              <div className="text-amber-300">{gdb.threadSummary}</div>
              <div className="space-y-1 rounded-md bg-zinc-900 p-3 text-zinc-200">
                {gdb.backtrace.map((frame, i) => (
                  <div key={i} className="break-all">
                    {frame}
                  </div>
                ))}
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                {Object.entries(gdb.locals).map(([k, v]) => (
                  <div key={k} className="rounded bg-zinc-900 px-2.5 py-1.5">
                    <span className="text-cyan-300">{k}</span>
                    <span className="text-zinc-500"> = </span>
                    <span className="text-emerald-300">{v}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-zinc-200 bg-white p-4 text-xs text-zinc-600">
            已复现问题现象，可在「日志」标签页查看详细过程输出。
          </div>
        )}
      </div>
    );
  }

  if (stageKey === 'build_and_fix') {
    const hold = attempt.workspaceHold;
    return (
      <div className="space-y-3">
        {attempt.humanFeedback && (
          <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900">
            <div className="font-semibold">本轮附带人工提示（第 {attempt.attempt} 次）</div>
            <div className="mt-1">{attempt.humanFeedback}</div>
          </div>
        )}

        <div className="rounded-lg border border-zinc-200 bg-white p-4 text-xs text-zinc-600">
          已完成代码修改与重新编译验证；请切换到「代码变更」标签页审阅具体 Patch Diff，或在必要时直接编辑补丁。
        </div>

        {/* Progressive Disclosure: infra/workspace metadata collapsed by default */}
        <details className="group rounded-lg border border-zinc-200 bg-white">
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50">
            <span className="inline-flex items-center gap-1.5">
              <ChevronRight className="h-3.5 w-3.5 text-zinc-400 transition group-open:rotate-90" />
              <span>运行环境与工作区接管信息</span>
            </span>
            <span className="font-mono text-[11px] text-zinc-400">
              {attempt.runnerNode ?? 'node-build-02'} · ccache
            </span>
          </summary>
          <div className="grid gap-3 border-t border-zinc-100 p-4 text-xs sm:grid-cols-2">
            <div>
              <div className="text-zinc-500">构建节点</div>
              <div className="mt-0.5 font-mono text-zinc-800">{attempt.runnerNode ?? 'node-build-02'}</div>
            </div>
            <div>
              <div className="text-zinc-500">构建加速</div>
              <div className="mt-0.5 text-zinc-800">ccache + 保留 build 目录增量 make</div>
            </div>
            {hold && (
              <>
                <div>
                  <div className="text-zinc-500">容器 ID ({hold.held ? '现场已保留' : '执行后释放'})</div>
                  <div className="mt-0.5 font-mono text-zinc-800">{hold.containerId}</div>
                </div>
                <div>
                  <div className="text-zinc-500">工作区路径</div>
                  <div className="mt-0.5 truncate font-mono text-zinc-700" title={hold.workspacePath}>
                    {hold.workspacePath}
                  </div>
                </div>
              </>
            )}
          </div>
        </details>
      </div>
    );
  }

  if (stageKey === 'targeted_check') {
    const cases = attempt.targetedCases ?? [];
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white px-4 py-2.5 text-xs">
          <code className="font-mono text-zinc-800">
            {attempt.targetedCheckCommand ?? 'make storage_unit_check'}
          </code>
          <span className="font-mono text-[11px] text-zinc-500">
            目录形态：{run.deploymentTopology}
          </span>
        </div>

        <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white">
          <table className="min-w-full divide-y divide-zinc-200 text-xs">
            <thead className="bg-zinc-50 text-left text-zinc-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">测试用例</th>
                <th className="px-4 py-2.5 font-medium">用例路径</th>
                <th className="px-4 py-2.5 font-medium">筛选方式</th>
                <th className="px-4 py-2.5 font-medium text-right">耗时</th>
                <th className="px-4 py-2.5 font-medium text-right">结果</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {cases.map((c) => (
                <tr key={c.name}>
                  <td className="px-4 py-2.5 font-mono font-medium text-zinc-900">{c.name}</td>
                  <td className="px-4 py-2.5 font-mono text-zinc-500">{c.suitePath}</td>
                  <td className="px-4 py-2.5 text-zinc-600">{c.matchedBy}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-zinc-500 tabular-nums">
                    {c.durationSec}s
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <span
                      className={`font-mono font-semibold ${
                        c.status === 'PASS' ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {c.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (stageKey === 'jenkins_full_ci') {
    const info = attempt.jenkinsInfo;
    if (!info) return null;
    const progressPct = Math.min(100, Math.round((info.elapsedMinutes / info.estimatedTotalMinutes) * 100));

    return (
      <div className="space-y-3">
        <div className="rounded-lg border border-zinc-200 bg-white p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm font-semibold text-zinc-900">
                  {info.jobName} #{info.buildNumber}
                </span>
                {info.buildSlotReleased && (
                  <span className="rounded border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[11px] text-zinc-600">
                    编译槽位已释放
                  </span>
                )}
              </div>
              <div className="mt-1.5 flex flex-wrap gap-3 font-mono text-xs text-zinc-500">
                <span>基线: {info.baselineBranch}</span>
                <span>MR: {info.mrForkBranch}</span>
                <span>轮询: {info.pollIntervalMinutes} min</span>
              </div>
            </div>

            {attempt.status === 'RUNNING' && info.externalState === 'RUNNING' && canAct && (
              <button
                type="button"
                onClick={onFastForwardJenkins}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
              >
                <FastForward className="h-3.5 w-3.5" />
                <span>快进 CI (Mock)</span>
              </button>
            )}
          </div>

          <div className="mt-4">
            <div className="mb-1 flex justify-between text-xs text-zinc-500 tabular-nums">
              <span>
                已耗时 {info.elapsedMinutes} / {info.estimatedTotalMinutes} min
              </span>
              <span className="font-mono">{progressPct}%</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-zinc-100">
              <div
                className="h-full rounded-full bg-zinc-800 transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        </div>

        {info.diffCases.length > 0 && (
          <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white">
            <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-50 px-4 py-2">
              <span className="text-xs font-semibold text-zinc-800">
                失败用例归因（共 {info.diffCases.length} 项差异）
              </span>
              <span className="text-[11px] text-zinc-500">区分用例抖动与代码回归</span>
            </div>
            <div className="divide-y divide-zinc-100">
              {info.diffCases.map((dc) => (
                <div key={dc.caseName} className="space-y-1.5 p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {dc.verdict === 'CODE_REGRESSION' ? (
                        <ShieldAlert className="h-4 w-4 text-rose-600" />
                      ) : (
                        <AlertTriangle className="h-4 w-4 text-amber-500" />
                      )}
                      <span className="font-mono font-semibold text-zinc-900">{dc.caseName}</span>
                      <span className="font-mono text-[11px] text-zinc-400">{dc.suite}</span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-zinc-500">
                        {dc.baselineResult} → {dc.mrResult}
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                          dc.verdict === 'CODE_REGRESSION'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {dc.verdict === 'CODE_REGRESSION'
                          ? '代码回归'
                          : `用例抖动 (${dc.kbMatch ?? 'FLAKY'})`}
                      </span>
                    </div>
                  </div>
                  <div className="rounded bg-zinc-950 px-3 py-1.5 font-mono text-[11px] text-zinc-200">
                    {dc.diffSnippet}
                  </div>
                  <p className="text-zinc-600">{dc.aiReason}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (stageKey === 'create_mr' && attempt.mrInfo) {
    const mr = attempt.mrInfo;
    return (
      <div className="rounded-lg border border-zinc-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <GitPullRequest className="mt-0.5 h-4 w-4 text-emerald-600" />
            <div>
              <div className="flex items-center gap-2">
                <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-zinc-700">
                  Draft {mr.mrNumber}
                </span>
                <span className="text-sm font-semibold text-zinc-900">{mr.title}</span>
              </div>
              <div className="mt-1 font-mono text-xs text-zinc-500">
                {mr.forkSource} → {mr.upstreamTarget}
              </div>
            </div>
          </div>

          <a
            href={mr.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-md border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
          >
            <span>打开 PR</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>

        <pre className="mt-4 whitespace-pre-wrap rounded-md border border-zinc-200 bg-zinc-50 p-3 font-mono text-xs text-zinc-700">
          {mr.bodyMarkdown}
        </pre>
      </div>
    );
  }

  if (stageKey === 'post_merge_sync') {
    const merged = attempt.status === 'PASSED';
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-white p-4">
        <div className="flex items-center gap-3">
          {merged ? (
            <CheckCircle2 className="h-5 w-5 text-emerald-600" />
          ) : (
            <GitMerge className="h-5 w-5 text-sky-600" />
          )}
          <div>
            <div className="text-sm font-semibold text-zinc-900">
              {merged ? 'MR 已合入，最终 Diff 已同步至知识库' : '等待 Draft MR 合入'}
            </div>
            <div className="mt-0.5 text-xs text-zinc-500">
              人工合入 MR 后，系统将自动提取最终 Diff 更新历史案例库。
            </div>
          </div>
        </div>

        {!merged && attempt.status !== 'PASSED' && canAct && (
          <button
            type="button"
            onClick={onSimulateMrMerged}
            className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800"
          >
            <GitMerge className="h-3.5 w-3.5" />
            <span>模拟 MR 已合入</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4 text-xs text-zinc-700">
      <div className="font-semibold text-zinc-900">{getStageTitle(stageKey)}</div>
      <div className="mt-2 flex items-center gap-4 text-zinc-500 tabular-nums">
        <span className="inline-flex items-center gap-1">
          <Clock className="h-3.5 w-3.5" /> 开始：{attempt.startedAt}
        </span>
        {attempt.finishedAt && <span>结束：{attempt.finishedAt}</span>}
      </div>
    </div>
  );
}
