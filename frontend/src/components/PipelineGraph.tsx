import { CheckCircle2, Circle, Loader2, Lock, PauseCircle, Unlock, XCircle } from 'lucide-react';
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
    case 'WAITING_EXTERNAL':
      return <PauseCircle className="h-4 w-4 shrink-0 text-sky-600" />;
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
    <aside className="w-full shrink-0 lg:w-60">
      <div className="rounded-lg border border-zinc-200 bg-white p-2">
        <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
          执行步骤
        </div>

        <nav className="space-y-0.5">
          {visibleDefs.map((def) => {
            const st = stages[def.key];
            const latest = st.attempts[st.attempts.length - 1];
            const isSelected = selectedStage === def.key;
            const gateLocked = !canEditGates || st.status === 'PASSED' || st.status === 'ABORTED';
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

                <button
                  type="button"
                  disabled={gateLocked}
                  title={
                    isManual
                      ? gateLocked
                        ? '人工审批节点'
                        : '人工审批节点（点击切换为自动通过）'
                      : gateLocked
                        ? '自动通过节点'
                        : '自动通过节点（点击切换为人工审批）'
                  }
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!gateLocked) onToggleGate(def.key);
                  }}
                  className={`shrink-0 rounded p-1 transition ${
                    isManual
                      ? 'text-amber-600 hover:bg-amber-50'
                      : 'text-zinc-300 opacity-0 group-hover:opacity-100 hover:bg-zinc-200/70 hover:text-zinc-600'
                  } ${gateLocked ? 'cursor-default' : ''}`}
                >
                  {isManual ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                </button>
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
