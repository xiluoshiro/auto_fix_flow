import { ChevronRight, Plus, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { StatusBadge } from '../components/StatusBadge';
import { STAGE_DEFINITIONS, getStageTitle, type PipelineRun, type RunStatus } from '../types/pipeline';

interface RunsListPageProps {
  runs: PipelineRun[];
  enableMockTrigger: boolean;
  onSelectRun: (runId: string) => void;
  onOpenCreate: () => void;
}

const CORE_STAGES = STAGE_DEFINITIONS.filter((s) => !s.isExtension);

export function RunsListPage({
  runs,
  enableMockTrigger,
  onSelectRun,
  onOpenCreate,
}: RunsListPageProps) {
  const [statusFilter, setStatusFilter] = useState<'ALL' | RunStatus>('ALL');
  const [query, setQuery] = useState('');

  const counts = useMemo(
    () => ({
      ALL: runs.length,
      WAITING_HUMAN: runs.filter((r) => r.status === 'WAITING_HUMAN').length,
      RUNNING: runs.filter((r) => r.status === 'RUNNING').length,
      REJECTED: runs.filter((r) => r.status === 'REJECTED' || r.status === 'FAILED' || r.status === 'ABORTED').length,
      COMPLETED: runs.filter((r) => r.status === 'COMPLETED').length,
    }),
    [runs],
  );

  const filteredRuns = useMemo(() => {
    const q = query.trim().toLowerCase();
    return runs.filter((r) => {
      if (statusFilter === 'REJECTED') {
        if (r.status !== 'REJECTED' && r.status !== 'FAILED' && r.status !== 'ABORTED') return false;
      } else if (statusFilter !== 'ALL' && r.status !== statusFilter) {
        return false;
      }
      if (
        q &&
        !r.ticketId.toLowerCase().includes(q) &&
        !r.title.toLowerCase().includes(q) &&
        !r.repoKey.toLowerCase().includes(q) &&
        !r.tVersion.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [runs, statusFilter, query]);

  const filterTabs: Array<{ key: 'ALL' | RunStatus; label: string; count: number }> = [
    { key: 'ALL', label: '全部', count: counts.ALL },
    { key: 'WAITING_HUMAN', label: '待审批', count: counts.WAITING_HUMAN },
    { key: 'RUNNING', label: '运行中', count: counts.RUNNING },
    { key: 'REJECTED', label: '已驳回', count: counts.REJECTED },
    { key: 'COMPLETED', label: '已完成', count: counts.COMPLETED },
  ];

  return (
    <div className="space-y-4">
      {/* Unified Filter Tabs & Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 border-b border-zinc-200 sm:border-b-0">
          {filterTabs.map((tab) => {
            const active = statusFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'bg-zinc-900 text-white'
                    : 'text-zinc-600 hover:bg-zinc-200/60 hover:text-zinc-900'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    active ? 'text-zinc-300' : 'text-zinc-400'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索任务..."
              className="h-8 w-56 rounded-md border border-zinc-300 bg-white pl-8 pr-3 text-xs text-zinc-800 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none"
            />
          </div>

          {enableMockTrigger && (
            <button
              type="button"
              onClick={onOpenCreate}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-zinc-900 px-3 text-xs font-medium text-white transition hover:bg-zinc-800"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>新建任务</span>
            </button>
          )}
        </div>
      </div>

      {/* Clean Scannable Table */}
      <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-zinc-200 text-xs">
            <thead className="bg-zinc-50/80 text-left text-zinc-500">
              <tr>
                <th className="w-28 px-4 py-2.5 font-medium">状态</th>
                <th className="min-w-[300px] px-4 py-2.5 font-medium">任务</th>
                <th className="w-48 px-4 py-2.5 font-medium">进度</th>
                <th className="w-44 px-4 py-2.5 text-right font-medium">更新</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {filteredRuns.map((run) => {
                const currentOrder =
                  STAGE_DEFINITIONS.find((d) => d.key === run.currentStage)?.order ?? 1;
                const currentTitle = getStageTitle(run.currentStage);
                const needsApproval = run.status === 'WAITING_HUMAN';

                return (
                  <tr
                    key={run.id}
                    onClick={() => onSelectRun(run.id)}
                    className="group cursor-pointer transition hover:bg-zinc-50/90"
                  >
                    <td className="px-4 py-3.5 align-top">
                      <StatusBadge status={run.status} pill={needsApproval} />
                    </td>

                    <td className="px-4 py-3.5">
                      <div className="text-[13px] font-medium text-zinc-900 group-hover:text-zinc-950">
                        {run.title}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-zinc-500">
                        <span>{run.ticketId}</span>
                        <span className="text-zinc-300">·</span>
                        <span>{run.tVersion}</span>
                        <span className="text-zinc-300">·</span>
                        <span>{run.baseBranch}</span>
                        <span className="text-zinc-300">·</span>
                        <span>{run.deploymentTopology}</span>
                        <span className="text-zinc-300">·</span>
                        <span>{run.buildMode}</span>
                      </div>
                    </td>

                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-1">
                        {CORE_STAGES.map((def) => {
                          const st = run.stages[def.key].status;
                          let bar = 'bg-zinc-200';
                          if (st === 'PASSED') bar = 'bg-emerald-500';
                          else if (st === 'WAITING_HUMAN') bar = 'bg-amber-500';
                          else if (st === 'RUNNING') bar = 'bg-blue-500 animate-pulse';
                          else if (st === 'REJECTED' || st === 'FAILED' || st === 'ABORTED') bar = 'bg-rose-500';
                          return (
                            <span
                              key={def.key}
                              title={`${def.order}. ${def.title}`}
                              className={`h-1.5 w-3.5 rounded-[2px] ${bar}`}
                            />
                          );
                        })}
                      </div>
                      <div className="mt-1.5 text-[11px] text-zinc-500 tabular-nums">
                        {Math.min(currentOrder, 7)}/7 {currentTitle}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        <div>
                          <div className="text-zinc-700">{run.creatorName}</div>
                          <div className="font-mono text-[11px] text-zinc-400 tabular-nums">
                            {run.updatedAt.slice(5, 16)}
                          </div>
                        </div>
                        <ChevronRight className="h-4 w-4 text-zinc-300 transition group-hover:text-zinc-600" />
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredRuns.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-12 text-center text-zinc-400">
                    暂无匹配的任务
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
