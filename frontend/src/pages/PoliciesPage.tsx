import { Bell, Lock, Save, Unlock } from 'lucide-react';
import { useState } from 'react';
import {
  STAGE_DEFINITIONS,
  type GateMode,
  type GlobalPipelinePolicy,
  type StageKey,
  type UserRole,
} from '../types/pipeline';

interface PoliciesPageProps {
  globalPolicy: GlobalPipelinePolicy;
  userRole: UserRole;
  onSaveGlobalPolicy: (policy: GlobalPipelinePolicy) => void;
}

export function PoliciesPage({
  globalPolicy,
  userRole,
  onSaveGlobalPolicy,
}: PoliciesPageProps) {
  const [draftGlobal, setDraftGlobal] = useState<GlobalPipelinePolicy>(() =>
    structuredClone(globalPolicy),
  );
  const [saved, setSaved] = useState(false);

  const isAdmin = userRole === 'admin';

  const toggleStageGate = (key: StageKey) => {
    if (!isAdmin) return;
    setDraftGlobal((prev) => ({
      ...prev,
      stageGates: {
        ...prev.stageGates,
        [key]: prev.stageGates[key] === 'AUTO' ? 'MANUAL' : 'AUTO',
      },
    }));
  };

  const handleSaveGlobal = () => {
    if (!isAdmin) return;
    onSaveGlobalPolicy(draftGlobal);
    setSaved(true);
    window.setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white px-4 py-2.5 text-xs text-zinc-600">
        <span>默认审批策略仅对新创建的任务生效，不会改变运行中任务的审批配置。</span>
        {!isAdmin && (
          <span className="rounded bg-zinc-100 px-2 py-0.5 font-mono text-[11px] font-medium text-zinc-700">
            只读视图（切换为 admin 角色可编辑）
          </span>
        )}
      </div>

      <section className="rounded-lg border border-zinc-200 bg-white p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">默认流程审批开关</h2>
            <p className="text-xs text-zinc-500">
              最近更新：{globalPolicy.updatedBy} · {globalPolicy.updatedAt}
            </p>
          </div>
          <button
            type="button"
            disabled={!isAdmin}
            onClick={handleSaveGlobal}
            className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{saved ? '已保存' : '保存审批策略'}</span>
          </button>
        </div>

        <div className="divide-y divide-zinc-100 rounded-lg border border-zinc-200">
          {STAGE_DEFINITIONS.map((def) => {
            const mode: GateMode = draftGlobal.stageGates[def.key];
            const isManual = mode === 'MANUAL';
            return (
              <div
                key={def.key}
                className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
              >
                <div>
                  <div className="flex items-center gap-2 font-medium text-zinc-800">
                    <span>
                      {def.order}. {def.title}
                    </span>
                    {def.isExtension && (
                      <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-500">
                        扩展步骤
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-zinc-500">{def.description}</div>
                </div>

                <button
                  type="button"
                  disabled={!isAdmin}
                  onClick={() => toggleStageGate(def.key)}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                    isManual
                      ? 'border-amber-200 bg-amber-50 text-amber-800'
                      : 'border-zinc-200 bg-zinc-50 text-zinc-700'
                  } disabled:cursor-not-allowed disabled:opacity-60`}
                >
                  {isManual ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                  <span>{isManual ? '人工审批' : '自动通过'}</span>
                </button>
              </div>
            );
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-zinc-50/70 px-3.5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-zinc-700">
            <Bell className="h-3.5 w-3.5 text-zinc-500" />
            <span>审批提醒与结果通知频道：</span>
            <input
              disabled={!isAdmin}
              value={draftGlobal.imBotChannel}
              onChange={(e) => setDraftGlobal({ ...draftGlobal, imBotChannel: e.target.value })}
              className="w-44 rounded border border-zinc-300 bg-white px-2 py-0.5 font-mono text-xs disabled:bg-zinc-100"
            />
          </div>
          <label className="flex cursor-pointer items-center gap-2 font-medium text-zinc-700">
            <input
              type="checkbox"
              disabled={!isAdmin}
              checked={draftGlobal.enableImBotNotify}
              onChange={(e) =>
                setDraftGlobal({ ...draftGlobal, enableImBotNotify: e.target.checked })
              }
              className="rounded border-zinc-300 text-zinc-900"
            />
            <span>启用 Bot 通知</span>
          </label>
        </div>
      </section>
    </div>
  );
}
