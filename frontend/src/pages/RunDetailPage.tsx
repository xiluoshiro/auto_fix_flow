import { ArrowLeft, GitBranch, PanelRightOpen } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CheckpointBar } from '../components/CheckpointBar';
import { DiagnosisSummaryStrip, RunDetailsDrawer } from '../components/JudgeCard';
import { LogViewer } from '../components/LogViewer';
import { PatchDiffViewer } from '../components/PatchDiffViewer';
import { PipelineGraph } from '../components/PipelineGraph';
import { StageContextPanel } from '../components/StageContextPanel';
import { StatusBadge } from '../components/StatusBadge';
import {
  STAGE_DEFINITIONS,
  type HumanActionType,
  type PipelineRun,
  type StageKey,
  type UserRole,
} from '../types/pipeline';

interface RunDetailPageProps {
  run: PipelineRun;
  userRole: UserRole;
  onBack: () => void;
  onToggleGate: (runId: string, stageKey: StageKey) => void;
  onToggleExtensions: (runId: string, enabled: boolean) => void;
  onAction: (
    runId: string,
    stageKey: StageKey,
    action: HumanActionType,
    payload?: { comment?: string; patchContent?: string; holdWorkspace?: boolean },
  ) => void;
  onFastForwardJenkins: (runId: string) => void;
  onSimulateMrMerged: (runId: string) => void;
}

function getDefaultTab(stageKey: StageKey): 'context' | 'patch' | 'logs' {
  if (stageKey === 'build_and_fix') return 'patch';
  return 'context';
}

export function RunDetailPage({
  run,
  userRole,
  onBack,
  onToggleGate,
  onToggleExtensions,
  onAction,
  onFastForwardJenkins,
  onSimulateMrMerged,
}: RunDetailPageProps) {
  const [selectedStage, setSelectedStage] = useState<StageKey>(run.currentStage);
  const [selectedAttemptNum, setSelectedAttemptNum] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<'context' | 'patch' | 'logs'>(() =>
    getDefaultTab(run.currentStage),
  );
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    setSelectedStage(run.currentStage);
    setSelectedAttemptNum(null);
    setActiveTab(getDefaultTab(run.currentStage));
  }, [run.id, run.currentStage]);

  const stageExec = run.stages[selectedStage];
  const latestAttempt = stageExec.attempts[stageExec.attempts.length - 1];
  const activeAttempt =
    (selectedAttemptNum
      ? stageExec.attempts.find((a) => a.attempt === selectedAttemptNum)
      : undefined) ?? latestAttempt;

  const stageDef = STAGE_DEFINITIONS.find((d) => d.key === selectedStage)!;
  const canAct = userRole === 'reviewer' || userRole === 'admin';

  const patchToView =
    activeAttempt?.patchContent ??
    run.stages.build_and_fix.attempts[run.stages.build_and_fix.attempts.length - 1]?.patchContent;

  const handleSelectStage = (key: StageKey) => {
    setSelectedStage(key);
    setSelectedAttemptNum(null);
    setActiveTab(getDefaultTab(key));
  };

  return (
    <div className="space-y-4">
      {/* Compact Breadcrumb & Title Header (No heavy card wrapper) */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-200 pb-3.5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-zinc-500 transition hover:bg-zinc-200/60 hover:text-zinc-900"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>任务</span>
            </button>
            <span className="text-zinc-300">/</span>
            <span className="font-mono text-xs font-semibold text-zinc-700">{run.ticketId}</span>
            <StatusBadge status={run.status} pill />
          </div>

          <h1 className="text-base font-semibold tracking-tight text-zinc-950">{run.title}</h1>

          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-zinc-500">
            <span className="inline-flex items-center gap-1">
              <GitBranch className="h-3 w-3" />
              {run.baseBranch} ← {run.forkBranch}
            </span>
            <span className="text-zinc-300">·</span>
            <span>{run.tVersion}</span>
            <span className="text-zinc-300">·</span>
            <span>{run.deploymentTopology}</span>
            <span className="text-zinc-300">·</span>
            <span>{run.buildMode}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50"
        >
          <PanelRightOpen className="h-3.5 w-3.5 text-zinc-500" />
          <span>详情与记录</span>
          {run.humanActions.length > 0 && (
            <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600 tabular-nums">
              {run.humanActions.length}
            </span>
          )}
        </button>
      </div>

      {/* 2-Pane Master-Detail Layout */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        <PipelineGraph
          stages={run.stages}
          selectedStage={selectedStage}
          showExtensionStages={run.showExtensionStages}
          canEditGates={canAct}
          onSelectStage={handleSelectStage}
          onToggleGate={(key) => onToggleGate(run.id, key)}
          onToggleExtensionStages={(enabled) => onToggleExtensions(run.id, enabled)}
        />

        {/* Right Primary Artifact Workspace */}
        <div className="min-w-0 flex-1 space-y-3">
          <CheckpointBar
            run={run}
            activeStageKey={run.currentStage}
            canAct={canAct}
            onAction={(stageKey, action, payload) => onAction(run.id, stageKey, action, payload)}
            onJumpToPatchEditor={() => {
              setSelectedStage('build_and_fix');
              setActiveTab('patch');
            }}
            onFastForwardJenkins={() => onFastForwardJenkins(run.id)}
          />

          <DiagnosisSummaryStrip judge={activeAttempt?.judge} />

          {/* Clean Stage Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 pb-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-zinc-900">
                {stageDef.order}. {stageDef.title}
              </h2>

              {stageExec.attempts.length > 1 && (
                <div className="flex items-center gap-1">
                  {stageExec.attempts.map((a) => {
                    const active = a.attempt === activeAttempt?.attempt;
                    return (
                      <button
                        key={a.attempt}
                        type="button"
                        onClick={() => setSelectedAttemptNum(a.attempt)}
                        className={`rounded px-2 py-0.5 font-mono text-[11px] font-medium transition tabular-nums ${
                          active
                            ? 'bg-zinc-900 text-white'
                            : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
                        }`}
                      >
                        #{a.attempt}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex items-center gap-1 text-xs">
              <button
                type="button"
                onClick={() => setActiveTab('patch')}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  activeTab === 'patch'
                    ? 'bg-zinc-900 text-white'
                    : 'text-zinc-600 hover:bg-zinc-100'
                }`}
              >
                代码变更
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('context')}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  activeTab === 'context'
                    ? 'bg-zinc-900 text-white'
                    : 'text-zinc-600 hover:bg-zinc-100'
                }`}
              >
                概览
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('logs')}
                className={`rounded-md px-2.5 py-1 font-medium transition tabular-nums ${
                  activeTab === 'logs'
                    ? 'bg-zinc-900 text-white'
                    : 'text-zinc-600 hover:bg-zinc-100'
                }`}
              >
                日志 ({activeAttempt?.logs.length ?? 0})
              </button>
            </div>
          </div>

          {activeTab === 'context' && (
            <StageContextPanel
              run={run}
              stageKey={selectedStage}
              attempt={activeAttempt}
              canAct={canAct}
              onFastForwardJenkins={() => onFastForwardJenkins(run.id)}
              onSimulateMrMerged={() => onSimulateMrMerged(run.id)}
            />
          )}

          {activeTab === 'patch' && (
            <PatchDiffViewer
              patchContent={patchToView}
              isColdBuild={activeAttempt?.isColdBuild}
              canOverride={canAct && run.status !== 'COMPLETED' && run.status !== 'ABORTED'}
              onSubmitOverride={(patch, comment) =>
                onAction(run.id, 'build_and_fix', 'OVERRIDE_PATCH', {
                  patchContent: patch,
                  comment,
                })
              }
            />
          )}

          {activeTab === 'logs' && (
            <LogViewer logs={activeAttempt?.logs ?? []} stageTitle={stageDef.title} />
          )}
        </div>
      </div>

      {/* On-Demand Slide-Over Details & Audit Drawer */}
      <RunDetailsDrawer
        open={drawerOpen}
        run={run}
        stageKey={selectedStage}
        attempt={activeAttempt}
        canEditGates={canAct}
        onToggleGate={(key) => onToggleGate(run.id, key)}
        onClose={() => setDrawerOpen(false)}
      />
    </div>
  );
}
