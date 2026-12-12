import { Bell, Lock, Save, Unlock } from 'lucide-react';
import { useState } from 'react';
import {
  STAGE_DEFINITIONS,
  type GateMode,
  type RepoPolicy,
  type StageKey,
  type UserRole,
} from '../types/pipeline';

interface PoliciesPageProps {
  policies: RepoPolicy[];
  userRole: UserRole;
  onSavePolicy: (policy: RepoPolicy) => void;
}

export function PoliciesPage({ policies, userRole, onSavePolicy }: PoliciesPageProps) {
  const [selectedKey, setSelectedKey] = useState(policies[0].repoKey);
  const current = policies.find((p) => p.repoKey === selectedKey) ?? policies[0];
  const [draft, setDraft] = useState<RepoPolicy>(() => structuredClone(current));
  const [savedToast, setSavedToast] = useState(false);

  const isAdmin = userRole === 'admin';

  const handleSelectRepo = (repoKey: string) => {
    setSelectedKey(repoKey);
    const found = policies.find((p) => p.repoKey === repoKey);
    if (found) setDraft(structuredClone(found));
  };

  const toggleStageGate = (key: StageKey) => {
    if (!isAdmin) return;
    setDraft((prev) => ({
      ...prev,
      stageGates: {
        ...prev.stageGates,
        [key]: prev.stageGates[key] === 'AUTO' ? 'MANUAL' : 'AUTO',
      },
    }));
  };

  const handleSave = () => {
    if (!isAdmin) return;
    onSavePolicy(draft);
    setSavedToast(true);
    window.setTimeout(() => setSavedToast(false), 2000);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white px-4 py-2.5 text-xs text-zinc-600">
        <span>修改默认策略仅对新创建的任务生效，不会改变运行中任务的审批配置。</span>
        {!isAdmin && (
          <span className="rounded bg-zinc-100 px-2 py-0.5 font-medium text-zinc-700">
            只读视图（切换为「管理员」角色可编辑）
          </span>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Repo Selector */}
        <div className="lg:col-span-3">
          <div className="rounded-lg border border-zinc-200 bg-white p-2">
            <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              代码仓库
            </div>
            <div className="space-y-0.5">
              {policies.map((p) => (
                <button
                  key={p.repoKey}
                  type="button"
                  onClick={() => handleSelectRepo(p.repoKey)}
                  className={`w-full rounded-md px-3 py-2 text-left text-xs transition ${
                    p.repoKey === selectedKey
                      ? 'bg-zinc-100 font-semibold text-zinc-950'
                      : 'text-zinc-700 hover:bg-zinc-50'
                  }`}
                >
                  <div>{p.repoKey}</div>
                  <div className="mt-0.5 font-mono text-[11px] text-zinc-400">
                    {p.defaultBaseBranch} · -j{p.makeJobs}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Policy Form */}
        <div className="lg:col-span-9">
          <div className="rounded-lg border border-zinc-200 bg-white p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-3">
              <div>
                <h2 className="text-sm font-semibold text-zinc-900">{draft.repoKey}</h2>
                <p className="text-xs text-zinc-500">
                  最近更新：{current.updatedBy} · {current.updatedAt}
                </p>
              </div>
              <button
                type="button"
                disabled={!isAdmin}
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{savedToast ? '已保存' : '保存配置'}</span>
              </button>
            </div>

            <div className="grid gap-3 text-xs sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium text-zinc-700">上游仓库</label>
                <input
                  disabled={!isAdmin}
                  value={draft.repoUrl}
                  onChange={(e) => setDraft({ ...draft, repoUrl: e.target.value })}
                  className="w-full rounded-md border border-zinc-300 px-3 py-1.5 font-mono disabled:bg-zinc-50"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-zinc-700">Fork 仓库</label>
                <input
                  disabled={!isAdmin}
                  value={draft.forkRepoUrl}
                  onChange={(e) => setDraft({ ...draft, forkRepoUrl: e.target.value })}
                  className="w-full rounded-md border border-zinc-300 px-3 py-1.5 font-mono disabled:bg-zinc-50"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-zinc-700">定向验证命令</label>
                <input
                  disabled={!isAdmin}
                  value={draft.makeCheckTarget}
                  onChange={(e) => setDraft({ ...draft, makeCheckTarget: e.target.value })}
                  className="w-full rounded-md border border-zinc-300 px-3 py-1.5 font-mono disabled:bg-zinc-50"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block font-medium text-zinc-700">编译核数 (make -j)</label>
                  <input
                    type="number"
                    min={1}
                    max={16}
                    disabled={!isAdmin}
                    value={draft.makeJobs}
                    onChange={(e) => setDraft({ ...draft, makeJobs: Number(e.target.value) || 4 })}
                    className="w-full rounded-md border border-zinc-300 px-3 py-1.5 font-mono disabled:bg-zinc-50"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-zinc-700">单机并发上限</label>
                  <input
                    type="number"
                    min={1}
                    max={4}
                    disabled={!isAdmin}
                    value={draft.maxNodeConcurrency}
                    onChange={(e) =>
                      setDraft({ ...draft, maxNodeConcurrency: Number(e.target.value) || 1 })
                    }
                    className="w-full rounded-md border border-zinc-300 px-3 py-1.5 font-mono disabled:bg-zinc-50"
                  />
                </div>
              </div>
            </div>

            <div className="mt-5 border-t border-zinc-100 pt-4">
              <h3 className="mb-2.5 text-xs font-semibold text-zinc-800">步骤审批开关</h3>
              <div className="divide-y divide-zinc-100 rounded-lg border border-zinc-200">
                {STAGE_DEFINITIONS.map((def) => {
                  const mode: GateMode = draft.stageGates[def.key];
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
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-zinc-50/70 px-3.5 py-2.5 text-xs">
              <div className="flex items-center gap-2 text-zinc-700">
                <Bell className="h-3.5 w-3.5 text-zinc-500" />
                <span>审批提醒推送至 {draft.imBotChannel}</span>
              </div>
              <label className="flex cursor-pointer items-center gap-2 font-medium text-zinc-700">
                <input
                  type="checkbox"
                  disabled={!isAdmin}
                  checked={draft.enableImBotNotify}
                  onChange={(e) => setDraft({ ...draft, enableImBotNotify: e.target.checked })}
                  className="rounded border-zinc-300 text-zinc-900"
                />
                <span>启用通知</span>
              </label>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
