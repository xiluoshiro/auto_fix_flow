import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import type { RunStatus, StageStatus } from '../types/pipeline';

interface StatusMeta {
  label: string;
  dotClass: string;
  textClass: string;
  mode: 'dot' | 'check' | 'spin' | 'x';
}

const STATUS_MAP: Record<StageStatus | RunStatus, StatusMeta> = {
  PENDING: {
    label: '待执行',
    dotClass: 'bg-zinc-300',
    textClass: 'text-zinc-500',
    mode: 'dot',
  },
  RUNNING: {
    label: '运行中',
    dotClass: 'text-blue-600',
    textClass: 'text-blue-700',
    mode: 'spin',
  },
  WAITING_EXTERNAL: {
    label: '等待外部',
    dotClass: 'bg-sky-500',
    textClass: 'text-sky-700',
    mode: 'dot',
  },
  WAITING_HUMAN: {
    label: '待审批',
    dotClass: 'bg-amber-500',
    textClass: 'text-amber-800',
    mode: 'dot',
  },
  PASSED: {
    label: '已通过',
    dotClass: 'text-emerald-600',
    textClass: 'text-emerald-700',
    mode: 'check',
  },
  COMPLETED: {
    label: '已完成',
    dotClass: 'text-emerald-600',
    textClass: 'text-emerald-700',
    mode: 'check',
  },
  FAILED: {
    label: '失败',
    dotClass: 'text-rose-600',
    textClass: 'text-rose-700',
    mode: 'x',
  },
  ABORTED: {
    label: '已终止',
    dotClass: 'bg-zinc-400',
    textClass: 'text-zinc-600',
    mode: 'dot',
  },
  SKIPPED: {
    label: '已跳过',
    dotClass: 'bg-zinc-300',
    textClass: 'text-zinc-400',
    mode: 'dot',
  },
};

export function StatusBadge({
  status,
  pill = false,
}: {
  status: StageStatus | RunStatus;
  pill?: boolean;
}) {
  const cfg = STATUS_MAP[status] ?? STATUS_MAP.PENDING;
  const wrapper = pill
    ? status === 'WAITING_HUMAN'
      ? 'rounded-md border border-amber-200 bg-amber-50/80 px-2 py-0.5'
      : 'rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5'
    : '';

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${cfg.textClass} ${wrapper}`}
    >
      {cfg.mode === 'spin' && <Loader2 className={`h-3.5 w-3.5 animate-spin ${cfg.dotClass}`} />}
      {cfg.mode === 'check' && <CheckCircle2 className={`h-3.5 w-3.5 ${cfg.dotClass}`} />}
      {cfg.mode === 'x' && <XCircle className={`h-3.5 w-3.5 ${cfg.dotClass}`} />}
      {cfg.mode === 'dot' && <span className={`h-2 w-2 rounded-full ${cfg.dotClass}`} />}
      <span>{cfg.label}</span>
    </span>
  );
}
