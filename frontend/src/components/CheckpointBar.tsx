import {
  CheckCircle2,
  FastForward,
  FileEdit,
  OctagonX,
  RotateCcw,
  ShieldAlert,
  Zap,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { getStageTitle, type HumanActionType, type PipelineRun, type StageKey } from '../types/pipeline';

interface CheckpointBarProps {
  run: PipelineRun;
  activeStageKey: StageKey;
  canAct: boolean;
  onAction: (
    stageKey: StageKey,
    action: HumanActionType,
    payload?: { comment?: string; holdWorkspace?: boolean },
  ) => void;
  onJumpToPatchEditor: () => void;
  onFastForwardJenkins: () => void;
}

export function CheckpointBar({
  run,
  activeStageKey,
  canAct,
  onAction,
  onJumpToPatchEditor,
  onFastForwardJenkins,
}: CheckpointBarProps) {
  const stage = run.stages[activeStageKey];
  const currentAttempt = stage.attempts[stage.attempts.length - 1];
  const [modalMode, setModalMode] = useState<'STEER' | 'REJECT' | 'ABORT' | null>(null);
  const [comment, setComment] = useState('');
  const [holdWorkspace, setHoldWorkspace] = useState(true);

  useEffect(() => {
    if (!modalMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalMode(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalMode]);

  if (run.status === 'COMPLETED' || run.status === 'ABORTED') {
    return null;
  }

  const isWaitingHuman = stage.status === 'WAITING_HUMAN';
  const isRunning = stage.status === 'RUNNING';
  const isRejected = stage.status === 'REJECTED' || stage.status === 'FAILED';
  const isJenkinsRunning =
    isRunning &&
    activeStageKey === 'jenkins_full_ci' &&
    currentAttempt?.jenkinsInfo?.externalState === 'RUNNING';
  const hasRegression =
    activeStageKey === 'jenkins_full_ci' &&
    currentAttempt?.jenkinsInfo?.diffCases.some((c) => c.verdict === 'CODE_REGRESSION');

  if (!isWaitingHuman && !isRunning && !isRejected) {
    return null;
  }

  const stageTitle = getStageTitle(activeStageKey);

  const openModal = (mode: 'STEER' | 'REJECT' | 'ABORT') => {
    setComment(
      mode === 'STEER'
        ? '请重点检查心跳清理路径中的迭代器失效与锁粒度，不要再排查 config_parser'
        : mode === 'REJECT'
          ? '请补充检查回调函数是否可能重入修改 sessions_ 容器'
          : '转为线下手工处理，终止当前自动任务',
    );
    setModalMode(mode);
  };

  const confirmModal = () => {
    if (!modalMode) return;
    if (modalMode === 'STEER') {
      onAction(activeStageKey, 'INTERVENE_STEER', { comment, holdWorkspace });
    } else if (modalMode === 'REJECT') {
      onAction(activeStageKey, 'REJECT_WITH_FEEDBACK', { comment });
    } else {
      onAction(activeStageKey, 'ABORT', { comment });
    }
    setModalMode(null);
  };

  return (
    <>
      <div
        className={`rounded-lg border px-4 py-2.5 ${
          isWaitingHuman
            ? 'border-amber-200 bg-amber-50/70'
            : isRejected
              ? 'border-rose-200 bg-rose-50/60'
              : 'border-zinc-200 bg-white'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs">
            <span
              className={`inline-flex h-2 w-2 rounded-full ${
                isWaitingHuman
                  ? 'bg-amber-500'
                  : isRejected
                    ? 'bg-rose-500'
                    : 'animate-pulse bg-blue-600'
              }`}
            />
            <div>
              <span className="font-semibold text-zinc-900">
                {isWaitingHuman && `${stageTitle} · 等待人工审批`}
                {isRunning && `${stageTitle} · 运行中`}
                {isRejected && `${stageTitle} · 已驳回`}
              </span>
              {!canAct && (
                <span className="ml-2 text-[11px] text-zinc-500">
                  （当前为 viewer 只读权限，请在右上角切换为 reviewer / admin）
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isRunning && !isJenkinsRunning && (
              <button
                type="button"
                disabled={!canAct}
                onClick={() => openModal('STEER')}
                className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Zap className="h-3.5 w-3.5" />
                <span>停止并补充提示</span>
              </button>
            )}

            {isJenkinsRunning && (
              <button
                type="button"
                disabled={!canAct}
                onClick={onFastForwardJenkins}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-50"
              >
                <FastForward className="h-3.5 w-3.5" />
                <span>快进 CI (Mock)</span>
              </button>
            )}

            {isRejected && (
              <button
                type="button"
                disabled={!canAct}
                onClick={() => openModal('REJECT')}
                className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>补充意见并重试</span>
              </button>
            )}

            {isWaitingHuman && hasRegression && (
              <button
                type="button"
                disabled={!canAct}
                onClick={() =>
                  onAction(activeStageKey, 'ROLLBACK_TO_FIX', {
                    comment: '针对 TxnWaiterOrderTest 回归：请保持锁内记录顺序，避免提前解锁插队',
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-md bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-50"
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                <span>回退重修</span>
              </button>
            )}

            {isWaitingHuman && activeStageKey === 'build_and_fix' && (
              <button
                type="button"
                disabled={!canAct}
                onClick={onJumpToPatchEditor}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
              >
                <FileEdit className="h-3.5 w-3.5" />
                <span>编辑补丁</span>
              </button>
            )}

            {isWaitingHuman && (
              <>
                <button
                  type="button"
                  disabled={!canAct}
                  onClick={() => openModal('REJECT')}
                  className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>打回重试</span>
                </button>
                <button
                  type="button"
                  disabled={!canAct}
                  onClick={() => onAction(activeStageKey, 'APPROVE')}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>通过并继续</span>
                </button>
              </>
            )}

            <button
              type="button"
              disabled={!canAct}
              onClick={() => openModal('ABORT')}
              className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
            >
              <OctagonX className="h-3.5 w-3.5" />
              <span>终止</span>
            </button>
          </div>
        </div>
      </div>

      {modalMode && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setModalMode(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/40 p-4"
        >
          <div className="w-full max-w-lg rounded-lg border border-zinc-200 bg-white p-5 shadow-xl">
            <h3 className="text-sm font-semibold text-zinc-900">
              {modalMode === 'STEER' && '停止当前执行并补充排查提示'}
              {modalMode === 'REJECT' && '打回并重新执行当前步骤'}
              {modalMode === 'ABORT' && '确认终止当前任务'}
            </h3>
            <p className="mt-1 text-xs text-zinc-500">
              {modalMode === 'STEER'
                ? '将中止本轮尝试，并把你的线索作为高优先级约束注入下一轮执行。'
                : modalMode === 'REJECT'
                  ? '将根据你的意见重新执行当前步骤。'
                  : '任务将停止并释放构建节点资源，已有日志与补丁会保留。'}
            </p>

            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              rows={4}
              className="mt-3 w-full rounded-md border border-zinc-300 p-3 text-xs text-zinc-800 focus:border-zinc-900 focus:outline-none"
              placeholder="输入排查方向、GDB 观察结果或意见..."
            />

            {modalMode === 'STEER' && (
              <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs text-zinc-700">
                <input
                  type="checkbox"
                  checked={holdWorkspace}
                  onChange={(e) => setHoldWorkspace(e.target.checked)}
                  className="rounded border-zinc-300 text-zinc-900"
                />
                <span>保留当前构建工作区（复用 build 目录增量编译）</span>
              </label>
            )}

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="rounded-md border border-zinc-200 px-3.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={confirmModal}
                className={`rounded-md px-4 py-1.5 text-xs font-medium text-white ${
                  modalMode === 'ABORT'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-zinc-900 hover:bg-zinc-800'
                }`}
              >
                确认
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
