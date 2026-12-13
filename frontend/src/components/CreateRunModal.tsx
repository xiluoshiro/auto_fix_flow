import { ChevronDown, ChevronRight, Plus, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  ASSIGNEE_OPTIONS,
  BUILD_MODES,
  DEPLOYMENT_TOPOLOGIES,
  STAGE_DEFINITIONS,
  type CreateRunPayload,
  type DemoScenario,
  type GateMode,
  type GlobalPipelinePolicy,
  type StageKey,
} from '../types/pipeline';

interface CreateRunModalProps {
  globalPolicy: GlobalPipelinePolicy;
  enableMockTrigger: boolean;
  onClose: () => void;
  onSubmit: (payload: CreateRunPayload) => void | Promise<void>;
}

const SCENARIO_LABEL: Record<DemoScenario, string> = {
  A_SMOOTH: '顺畅路径',
  B_AI_DRIFT_STEER: 'AI 跑偏模拟',
  C_JENKINS_REGRESSION: 'CI 回归模拟',
};

export function CreateRunModal({
  globalPolicy,
  enableMockTrigger,
  onClose,
  onSubmit,
}: CreateRunModalProps) {
  const [ticketId, setTicketId] = useState('BUG-8955');
  const [tVersion, setTVersion] = useState('508.0.T1.B300');
  const [assignee, setAssignee] = useState<string>(ASSIGNEE_OPTIONS[0]);

  const [baseBranch, setBaseBranch] = useState('dev_storage');
  const [deploymentTopology, setDeploymentTopology] = useState<string>(DEPLOYMENT_TOPOLOGIES[0]);
  const [buildMode, setBuildMode] = useState<string>(BUILD_MODES[0]);

  const [title, setTitle] = useState('高并发节点下线后偶发索引压缩空指针崩溃');
  const [description, setDescription] = useState(
    'T 版本压测环境中下线 1 个存储节点并触发后台 compaction，storage_server 约 3 分钟内触发 SIGSEGV。',
  );

  const [scenario, setScenario] = useState<DemoScenario>('A_SMOOTH');
  const [showExtensionStages, setShowExtensionStages] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [stageGates, setStageGates] = useState<Record<StageKey, GateMode>>({
    ...globalPolicy.stageGates,
  });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const toggleGate = (key: StageKey) => {
    setStageGates((prev) => ({
      ...prev,
      [key]: prev[key] === 'AUTO' ? 'MANUAL' : 'AUTO',
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      await onSubmit({
        ticketId,
        title,
        assignee,
        baseBranch,
        tVersion,
        deploymentTopology,
        buildMode,
        description,
        scenario,
        showExtensionStages,
        stageGates,
      });
    } catch {
      // handled by store error banner
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/40 p-4"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-zinc-900">新建修复任务</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 overflow-y-auto p-5 text-xs">
          {/* Row 1: 问题单号 | 问题版本 | 责任人 */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-zinc-700">问题单号</label>
              <input
                required
                value={ticketId}
                onChange={(e) => setTicketId(e.target.value)}
                className="w-full rounded-md border border-zinc-300 px-3 py-1.5 font-mono focus:border-zinc-900 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-zinc-700">问题版本</label>
              <input
                required
                value={tVersion}
                onChange={(e) => setTVersion(e.target.value)}
                placeholder="例如 508.0.T1.B300"
                className="w-full rounded-md border border-zinc-300 px-3 py-1.5 font-mono focus:border-zinc-900 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-zinc-700">责任人</label>
              <select
                value={assignee}
                onChange={(e) => setAssignee(e.target.value)}
                className="w-full rounded-md border border-zinc-300 px-3 py-1.5 focus:border-zinc-900 focus:outline-none"
              >
                {ASSIGNEE_OPTIONS.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Row 2: 基线分支 | 部署形态 | 编包方式 */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-zinc-700">基线分支</label>
              <input
                required
                value={baseBranch}
                onChange={(e) => setBaseBranch(e.target.value)}
                className="w-full rounded-md border border-zinc-300 px-3 py-1.5 font-mono focus:border-zinc-900 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-zinc-700">部署形态</label>
              <select
                value={deploymentTopology}
                onChange={(e) => setDeploymentTopology(e.target.value)}
                className="w-full rounded-md border border-zinc-300 px-3 py-1.5 font-mono focus:border-zinc-900 focus:outline-none"
              >
                {DEPLOYMENT_TOPOLOGIES.map((topo) => (
                  <option key={topo} value={topo}>
                    {topo}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-zinc-700">编包方式</label>
              <select
                value={buildMode}
                onChange={(e) => setBuildMode(e.target.value)}
                className="w-full rounded-md border border-zinc-300 px-3 py-1.5 font-mono focus:border-zinc-900 focus:outline-none"
              >
                {BUILD_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {mode}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Row 3: 任务标题 */}
          <div>
            <label className="mb-1 block font-medium text-zinc-700">任务标题</label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-md border border-zinc-300 px-3 py-1.5 focus:border-zinc-900 focus:outline-none"
            />
          </div>

          {/* Row 4: 缺陷描述 */}
          <div>
            <label className="mb-1 block font-medium text-zinc-700">缺陷描述</label>
            <textarea
              required
              rows={5}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="输入现象描述、触发条件、关键日志或堆栈摘要..."
              className="w-full rounded-md border border-zinc-300 px-3 py-2 leading-5 focus:border-zinc-900 focus:outline-none"
            />
          </div>

          {/* Row 5: 高级选项 */}
          <div className="rounded-md border border-zinc-200 bg-zinc-50/70">
            <button
              type="button"
              onClick={() => setShowAdvanced(!showAdvanced)}
              className="flex w-full items-center justify-between px-3.5 py-2 text-left font-medium text-zinc-700 hover:bg-zinc-100/70"
            >
              <span className="inline-flex items-center gap-1.5">
                {showAdvanced ? (
                  <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-zinc-500" />
                )}
                <span>高级选项（审批节点开关{enableMockTrigger ? '与联调模拟' : ''}）</span>
              </span>
              {enableMockTrigger && (
                <span className="text-[11px] text-zinc-500">{SCENARIO_LABEL[scenario]}</span>
              )}
            </button>

            {showAdvanced && (
              <div className="space-y-3 border-t border-zinc-200 p-3.5">
                {enableMockTrigger && (
                  <div>
                    <div className="mb-1 font-medium text-zinc-700">Mock 执行结果模拟</div>
                    <p className="mb-2 text-[11px] text-zinc-500">
                      仅用于当前离线联调时模拟不同流程分支（正式接入内网编译与 CI 后无此选项）：
                    </p>
                    <div className="grid gap-2 sm:grid-cols-3">
                      {[
                        {
                          id: 'A_SMOOTH' as DemoScenario,
                          title: '顺畅路径',
                          desc: '各步骤自动跑通并顺利生成 Draft MR',
                        },
                        {
                          id: 'B_AI_DRIFT_STEER' as DemoScenario,
                          title: 'AI 跑偏模拟',
                          desc: '第 3 步改错文件卡死，用于演练「停止并补充提示」',
                        },
                        {
                          id: 'C_JENKINS_REGRESSION' as DemoScenario,
                          title: 'CI 回归模拟',
                          desc: '第 5 步全量 CI 检出回归，用于演练「回退重修」',
                        },
                      ].map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setScenario(item.id)}
                          className={`rounded-md border p-2 text-left transition ${
                            scenario === item.id
                              ? 'border-zinc-900 bg-white ring-1 ring-zinc-900'
                              : 'border-zinc-200 bg-white/70 hover:bg-white'
                          }`}
                        >
                          <div className="font-medium text-zinc-900">{item.title}</div>
                          <div className="mt-0.5 text-[11px] leading-4 text-zinc-500">
                            {item.desc}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="font-medium text-zinc-700">本次审批节点设置</span>
                    <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-600">
                      <input
                        type="checkbox"
                        checked={showExtensionStages}
                        onChange={(e) => setShowExtensionStages(e.target.checked)}
                        className="rounded border-zinc-300 text-zinc-900"
                      />
                      <span>启用扩展步骤 (8-9)</span>
                    </label>
                  </div>
                  <div className="grid gap-1.5 sm:grid-cols-4">
                    {STAGE_DEFINITIONS.filter((d) => !d.isExtension || showExtensionStages).map(
                      (def) => {
                        const mode = stageGates[def.key];
                        return (
                          <button
                            key={def.key}
                            type="button"
                            onClick={() => toggleGate(def.key)}
                            className={`flex items-center justify-between rounded-md border px-2 py-1 text-[11px] font-medium ${
                              mode === 'MANUAL'
                                ? 'border-amber-300 bg-amber-50 text-amber-900'
                                : 'border-zinc-200 bg-white text-zinc-700'
                            }`}
                          >
                            <span className="truncate">
                              {def.order}. {def.shortTitle}
                            </span>
                            <span className="ml-1 font-mono text-[10px]">
                              {mode === 'MANUAL' ? '人工' : '自动'}
                            </span>
                          </button>
                        );
                      },
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 border-t border-zinc-200 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-zinc-200 px-4 py-1.5 font-medium text-zinc-700 hover:bg-zinc-50"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-4 py-1.5 font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{submitting ? '创建中...' : '创建并启动'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
