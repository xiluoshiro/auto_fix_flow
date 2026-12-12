import { Bell, Lock, Save, Unlock } from 'lucide-react';
import { useState } from 'react';
import {
  STAGE_DEFINITIONS,
  type GateMode,
  type GlobalPipelinePolicy,
  type RepoPolicy,
  type StageKey,
  type UserRole,
} from '../types/pipeline';

interface PoliciesPageProps {
  globalPolicy: GlobalPipelinePolicy;
  policies: RepoPolicy[];
  userRole: UserRole;
  onSaveGlobalPolicy: (policy: GlobalPipelinePolicy) => void;
  onSaveRepoPolicy: (policy: RepoPolicy) => void;
}

export function PoliciesPage({
  globalPolicy,
  policies,
  userRole,
  onSaveGlobalPolicy,
  onSaveRepoPolicy,
}: PoliciesPageProps) {
  const [draftGlobal, setDraftGlobal] = useState<GlobalPipelinePolicy>(() =>
    structuredClone(globalPolicy),
  );
  const [selectedRepoKey, setSelectedRepoKey] = useState(policies[0].repoKey);
  const currentRepo = policies.find((p) => p.repoKey === selectedRepoKey) ?? policies[0];
  const [draftRepo, setDraftRepo] = useState<RepoPolicy>(() => structuredClone(currentRepo));
  const [savedFlag, setSavedFlag] = useState<'global' | 'repo' | null>(null);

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
    setSavedFlag('global');
    window.setTimeout(() => setSavedFlag(null), 2000);
  };

  const handleSelectRepo = (repoKey: string) => {
    setSelectedRepoKey(repoKey);
    const found = policies.find((p) => p.repoKey === repoKey);
    if (found) setDraftRepo(structuredClone(found));
  };

  const handleSaveRepo = () => {
    if (!isAdmin) return;
    onSaveRepoPolicy(draftRepo);
    setSavedFlag('repo');
    window.setTimeout(() => setSavedFlag(null), 2000);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white px-4 py-2.5 text-xs text-zinc-600">
        <span>默认审批策略仅对新创建的任务生效，不会改变运行中任务的审批配置。</span>
        {!isAdmin && (
          <span className="rounded bg-zinc-100 px-2 py-0.5 font-mono text-[11px] font-medium text-zinc-700">
            只读视图（切换为 admin 角色可编辑）
          </span>
        )}
      </div>

      {/* Section 1: Global Pipeline Checkpoint Policy */}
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
            <span>{savedFlag === 'global' ? '已保存' : '保存审批策略'}</span>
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

      {/* Section 2: Registered Repo Presets (Fixed Upstream/Fork URLs + Repo Test Presets) */}
      <section className="rounded-lg border border-zinc-200 bg-white p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">仓库预设参数</h2>
            <p className="text-xs text-zinc-500">
              上游与 Fork 仓库地址由后端固定托管；此处仅配置各仓库的默认基线与定向验证命令。
            </p>
          </div>
          <button
            type="button"
            disabled={!isAdmin}
            onClick={handleSaveRepo}
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{savedFlag === 'repo' ? '已保存' : '保存仓库预设'}</span>
          </button>
        </div>

        <div className="grid gap-4 lg:grid-cols-12">
          <div className="space-y-1 lg:col-span-3">
            {policies.map((p) => (
              <button
                key={p.repoKey}
                type="button"
                onClick={() => handleSelectRepo(p.repoKey)}
                className={`w-full rounded-md px-3 py-2 text-left text-xs transition ${
                  p.repoKey === selectedRepoKey
                    ? 'bg-zinc-100 font-semibold text-zinc-950'
                    : 'text-zinc-700 hover:bg-zinc-50'
                }`}
              >
                <div>{p.repoKey}</div>
                <div className="mt-0.5 font-mono text-[11px] text-zinc-400">
                  {p.defaultBaseBranch}
                </div>
              </button>
            ))}
          </div>

          <div className="space-y-3 text-xs lg:col-span-9">
            <div className="grid gap-2 rounded-md border border-zinc-200 bg-zinc-50/70 p-3 sm:grid-cols-2">
              <div>
                <div className="text-zinc-500">上游主仓（只读）</div>
                <div className="mt-0.5 truncate font-mono text-zinc-700" title={draftRepo.repoUrl}>
                  {draftRepo.repoUrl}
                </div>
              </div>
              <div>
                <div className="text-zinc-500">Fork 推送仓（只读）</div>
                <div className="mt-0.5 truncate font-mono text-zinc-700" title={draftRepo.forkRepoUrl}>
                  {draftRepo.forkRepoUrl}
                </div>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block font-medium text-zinc-700">默认基线分支</label>
                <input
                  disabled={!isAdmin}
                  value={draftRepo.defaultBaseBranch}
                  onChange={(e) =>
                    setDraftRepo({ ...draftRepo, defaultBaseBranch: e.target.value })
                  }
                  className="w-full rounded-md border border-zinc-300 px-3 py-1.5 font-mono disabled:bg-zinc-50"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-zinc-700">默认部署形态</label>
                <select
                  disabled={!isAdmin}
                  value={draftRepo.defaultDeploymentTopology}
                  onChange={(e) =>
                    setDraftRepo({ ...draftRepo, defaultDeploymentTopology: e.target.value })
                  }
                  className="w-full rounded-md border border-zinc-300 px-3 py-1.5 font-mono disabled:bg-zinc-50"
                >
                  {draftRepo.availableTopologies.map((topo) => (
                    <option key={topo} value={topo}>
                      {topo}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-medium text-zinc-700">定向验证命令</label>
                <input
                  disabled={!isAdmin}
                  value={draftRepo.makeCheckTarget}
                  onChange={(e) => setDraftRepo({ ...draftRepo, makeCheckTarget: e.target.value })}
                  className="w-full rounded-md border border-zinc-300 px-3 py-1.5 font-mono disabled:bg-zinc-50"
                />
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
