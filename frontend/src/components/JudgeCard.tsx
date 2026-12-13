import { BookOpen, ChevronDown, ChevronRight, History, Lock, Unlock, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  STAGE_DEFINITIONS,
  getStageTitle,
  type HumanActionRecord,
  type JudgeResult,
  type PipelineRun,
  type StageAttempt,
  type StageKey,
} from '../types/pipeline';

const ACTION_LABEL: Record<HumanActionRecord['actionType'], string> = {
  APPROVE: '通过并继续',
  INTERVENE_STEER: '停止并补充提示',
  REJECT_WITH_FEEDBACK: '打回重试',
  OVERRIDE_PATCH: '编辑补丁',
  ROLLBACK_TO_FIX: '回退重修',
  ABORT: '终止任务',
  TOGGLE_GATE: '切换审批开关',
};

export function DiagnosisSummaryStrip({ judge }: { judge?: JudgeResult }) {
  const [expanded, setExpanded] = useState(false);

  if (!judge) return null;

  const hasDetails = judge.kbReferences.length > 0 || judge.recommendations.length > 0;

  return (
    <div className="rounded-lg border border-zinc-200 bg-zinc-50/80 px-4 py-2.5 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <div className="font-semibold text-zinc-900">{judge.verdict}</div>
          <p className="text-zinc-600">{judge.summary}</p>
        </div>

        {hasDetails && (
          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            className="inline-flex shrink-0 items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-zinc-500 hover:bg-zinc-200/60 hover:text-zinc-800"
          >
            {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            <span>参考与建议</span>
          </button>
        )}
      </div>

      {expanded && hasDetails && (
        <div className="mt-2.5 space-y-2 border-t border-zinc-200/80 pt-2.5">
          {judge.kbReferences.map((ref) => (
            <div key={ref.refId} className="rounded-md border border-zinc-200 bg-white p-2.5">
              <div className="flex items-center justify-between font-medium text-zinc-800">
                <span>{ref.title}</span>
                <span className="font-mono text-[10px] text-zinc-400">
                  {ref.kb} · {ref.refId}
                </span>
              </div>
              <div className="mt-1 text-[11px] text-zinc-500">{ref.snippet}</div>
            </div>
          ))}

          {judge.recommendations.length > 0 && (
            <ul className="list-disc space-y-1 pl-4 text-zinc-600">
              {judge.recommendations.map((rec, i) => (
                <li key={i}>{rec}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

interface RunDetailsDrawerProps {
  open: boolean;
  run: PipelineRun;
  stageKey: StageKey;
  attempt?: StageAttempt;
  canEditGates: boolean;
  onToggleGate: (stageKey: StageKey) => void;
  onClose: () => void;
}

export function RunDetailsDrawer({
  open,
  run,
  stageKey,
  attempt,
  canEditGates,
  onToggleGate,
  onClose,
}: RunDetailsDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const kbRefs = attempt?.judge?.kbReferences ?? [];

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex justify-end bg-zinc-950/30"
    >
      <div className="flex h-full w-full max-w-md flex-col border-l border-zinc-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-3.5">
          <div className="text-sm font-semibold text-zinc-900">任务详情与操作记录</div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5 text-xs">
          {/* Metadata */}
          <section className="space-y-2">
            <h3 className="font-semibold uppercase tracking-wider text-zinc-400">基础信息</h3>
            <dl className="space-y-1.5 rounded-lg border border-zinc-200 bg-zinc-50/70 p-3">
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">流水线 ID</dt>
                <dd className="font-mono text-zinc-800">{run.id}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">问题版本</dt>
                <dd className="font-mono text-zinc-800">{run.tVersion}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">部署形态</dt>
                <dd className="font-mono text-zinc-800">{run.deploymentTopology}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">编包方式</dt>
                <dd className="font-mono text-zinc-800">{run.buildMode}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">责任人</dt>
                <dd className="text-zinc-800">{run.creatorName}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">创建时间</dt>
                <dd className="font-mono text-zinc-600 tabular-nums">{run.createdAt}</dd>
              </div>
            </dl>
          </section>

          {/* Environment & Workspace */}
          {attempt && (
            <section className="space-y-2">
              <h3 className="font-semibold uppercase tracking-wider text-zinc-400">
                当前环境（{getStageTitle(stageKey)}）
              </h3>
              <dl className="space-y-1.5 rounded-lg border border-zinc-200 bg-zinc-50/70 p-3">
                <div className="flex justify-between gap-2">
                  <dt className="text-zinc-500">执行节点</dt>
                  <dd className="font-mono text-zinc-800">{attempt.runnerNode ?? '-'}</dd>
                </div>
                {attempt.workspaceHold && (
                  <>
                    <div className="flex justify-between gap-2">
                      <dt className="text-zinc-500">容器 ID</dt>
                      <dd className="font-mono text-zinc-800">{attempt.workspaceHold.containerId}</dd>
                    </div>
                    <div>
                      <dt className="text-zinc-500">工作区路径</dt>
                      <dd className="mt-0.5 break-all font-mono text-[11px] text-zinc-700">
                        {attempt.workspaceHold.workspacePath}
                      </dd>
                    </div>
                  </>
                )}
              </dl>
            </section>
          )}

          {/* Knowledge Base */}
          {kbRefs.length > 0 && (
            <section className="space-y-2">
              <h3 className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-zinc-400">
                <BookOpen className="h-3.5 w-3.5" />
                <span>知识库匹配</span>
              </h3>
              <div className="space-y-2">
                {kbRefs.map((ref) => (
                  <div key={ref.refId} className="rounded-lg border border-zinc-200 p-3">
                    <div className="font-medium text-zinc-800">{ref.title}</div>
                    <div className="mt-1 text-zinc-500">{ref.snippet}</div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Per-Run Checkpoint Gates */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold uppercase tracking-wider text-zinc-400">步骤审批设置</h3>
              <span className="text-[11px] text-zinc-400">未完成步骤可动态调整</span>
            </div>
            <div className="divide-y divide-zinc-100 rounded-lg border border-zinc-200 bg-white">
              {STAGE_DEFINITIONS.filter((d) => !d.isExtension || run.showExtensionStages).map(
                (def) => {
                  const st = run.stages[def.key];
                  const isFinished = st.status === 'PASSED' || st.status === 'ABORTED';
                  const locked = !canEditGates || isFinished || st.status === 'WAITING_HUMAN';
                  const isManual = st.gateMode === 'MANUAL';

                  return (
                    <div
                      key={def.key}
                      className="flex items-center justify-between px-3 py-2 text-xs"
                    >
                      <span className="text-zinc-700">
                        {def.order}. {def.title}
                      </span>
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() => onToggleGate(def.key)}
                        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition ${
                          isManual
                            ? 'border-amber-200 bg-amber-50 text-amber-800'
                            : 'border-zinc-200 bg-zinc-50 text-zinc-600'
                        } disabled:cursor-not-allowed disabled:opacity-50`}
                      >
                        {isManual ? (
                          <Lock className="h-3 w-3" />
                        ) : (
                          <Unlock className="h-3 w-3" />
                        )}
                        <span>{isManual ? '人工审批' : '自动通过'}</span>
                      </button>
                    </div>
                  );
                },
              )}
            </div>
          </section>

          {/* Audit Log */}
          <section className="space-y-2">
            <h3 className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-zinc-400">
              <History className="h-3.5 w-3.5" />
              <span>操作记录 ({run.humanActions.length})</span>
            </h3>

            {run.humanActions.length === 0 ? (
              <div className="text-zinc-400">暂无人工操作记录</div>
            ) : (
              <div className="space-y-2">
                {run.humanActions.map((act) => (
                  <div key={act.id} className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-zinc-800">
                        {ACTION_LABEL[act.actionType]}
                      </span>
                      <span className="font-mono text-[10px] text-zinc-400 tabular-nums">
                        {act.createdAt}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-zinc-500">
                      {act.operatorName} · {getStageTitle(act.stageKey)}
                      {act.attempt > 1 ? ` (#${act.attempt})` : ''}
                    </div>
                    <div className="mt-1 text-zinc-700">{act.comment}</div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
