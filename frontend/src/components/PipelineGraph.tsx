import { CheckCircle2, Circle, Loader2, Lock, Unlock, XCircle } from 'lucide-react';
import {
  STAGE_DEFINITIONS,
  type StageExecution,
  type StageKey,
  type StageStatus,
} from '../types/pipeline';

interface PipelineGraphProps {
  stages: Record<StageKey, StageExecution>;
  selectedStage: StageKey;
  showExtensionStages: boolean;
  canEditGates: boolean;
  onSelectStage: (key: StageKey) => void;
  onToggleGate: (key: StageKey) => void;
  onToggleExtensionStages: (enabled: boolean) => void;
}

function StepIcon({ status }: { status: StageStatus }) {
  switch (status) {
    case 'PASSED':
      return <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />;
    case 'RUNNING':
      return <Loader2 className="h-4 w-4 shrink-0 animate-spin text-blue-600" />;
    case 'WAITING_HUMAN':
      return (
        <span className="flex h-4 w-4 shrink-0 items-center justify-center">
          <span className="h-2.5 w-2.5 rounded-full bg-amber-500 ring-2 ring-amber-200" />
        </span>
      );
    case 'REJECTED':
    case 'FAILED':
    case 'ABORTED':
      return <XCircle className="h-4 w-4 shrink-0 text-rose-600" />;
    default:
      return <Circle className="h-4 w-4 shrink-0 text-zinc-300" />;
  }
}

export function PipelineGraph({
  stages,
  selectedStage,
  showExtensionStages,
  canEditGates,
  onSelectStage,
  onToggleGate,
  onToggleExtensionStages,
}: PipelineGraphProps) {
  const visibleDefs = STAGE_DEFINITIONS.filter((def) => !def.isExtension || showExtensionStages);

  return (
    <aside className="w-full shrink-0 lg:w-64">
      <div className="rounded-lg border border-zinc-200 bg-white p-2">
        <div className="flex items-center justify-between px-2.5 py-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
            执行步骤
          </span>
          {canEditGates && (
            <span className="text-[10px] text-zinc-400" title="未完成步骤可直接切换人工审批或自动通过">
              点击开关可改审批
            </span>
          )}
        </div>

        <nav className="space-y-0.5">
          {visibleDefs.map((def) => {
            const st = stages[def.key];
            const latest = st.attempts[st.attempts.length - 1];
            const isSelected = selectedStage === def.key;
            const isFinished = st.status === 'PASSED' || st.status === 'ABORTED';
            const gateLocked = !canEditGates || isFinished || st.status === 'WAITING_HUMAN';
            const isManual = st.gateMode === 'MANUAL';

            return (
              <div
                key={def.key}
                role="button"
                tabIndex={0}
                onClick={() => onSelectStage(def.key)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') onSelectStage(def.key);
                }}
                className={`group flex cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left transition ${
                  isSelected
                    ? 'bg-zinc-100 text-zinc-950 font-medium'
                    : 'text-zinc-700 hover:bg-zinc-50'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <StepIcon status={st.status} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 truncate text-[13px]">
                      <span className="truncate">
                        {def.order}. {def.title}
                      </span>
                      {st.currentAttempt > 1 && (
                        <span className="rounded bg-zinc-200/80 px-1 font-mono text-[10px] text-zinc-600 tabular-nums">
                          #{st.currentAttempt}
                        </span>
                      )}
                    </div>
                    {latest?.durationLabel && (
                      <div className="font-mono text-[11px] text-zinc-400 tabular-nums">
                        {latest.durationLabel}
                      </div>
                    )}
                  </div>
                </div>

                {!gateLocked ? (
                  <button
                    type="button"
                    title={
                      isManual
                        ? '当前：人工审批（点击切换为自动通过）'
                        : '当前：自动通过（点击切换为人工审批）'
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleGate(def.key);
                    }}
                    className={`inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition ${
                      isManual
                        ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                        : 'border-zinc-200 bg-white text-zinc-500 hover:border-zinc-400 hover:text-zinc-800'
                    }`}
                  >
                    {isManual ? <Lock className="h-2.5 w-2.5" /> : <Unlock className="h-2.5 w-2.5" />}
                    <span>{isManual ? '人工' : '自动'}</span>
                  </button>
                ) : (
                  isManual && (
                    <span
                      title={isFinished ? '已完成步骤（人工审批）' : '当前仅 reviewer/admin 可切换'}
                      className="shrink-0 px-1 text-amber-500/80"
                    >
                      <Lock className="h-3 w-3" />
                    </span>
                  )
                )}
              </div>
            );
          })}
        </nav>

        <div className="mt-1 border-t border-zinc-100 pt-1">
          <button
            type="button"
            onClick={() => onToggleExtensionStages(!showExtensionStages)}
            className="w-full rounded-md px-2.5 py-1.5 text-left text-[11px] text-zinc-400 transition hover:bg-zinc-50 hover:text-zinc-700"
          >
            {showExtensionStages ? '隐藏扩展步骤' : '显示扩展步骤 (2)'}
          </button>
        </div>
      </div>
    </aside>
  );
}
