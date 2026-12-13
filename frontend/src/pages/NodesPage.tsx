import { ChevronDown, ChevronRight, Pencil, PlusCircle, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { RunnerNode, UserRole } from '../types/pipeline';

interface NodesPageProps {
  nodes: RunnerNode[];
  userRole: UserRole;
  onUpdateNode: (
    nodeId: string,
    patch: Partial<Pick<RunnerNode, 'maxConcurrency' | 'makeJobsCap' | 'queues' | 'status'>>,
  ) => void;
}

const ALL_QUEUE_OPTIONS: Array<{ id: string; label: string }> = [
  { id: 'cpp_build', label: '编译构建 (cpp_build)' },
  { id: 't_repro', label: 'T版复现 (t_repro)' },
  { id: 'host_ai_agent', label: 'AI 分析 (host_ai_agent)' },
  { id: 'control_plane', label: '控制调度 (control_plane)' },
];

export function NodesPage({ nodes, userRole, onUpdateNode }: NodesPageProps) {
  const [showScaleGuide, setShowScaleGuide] = useState(false);
  const [editingNode, setEditingNode] = useState<RunnerNode | null>(null);
  const [concurrency, setConcurrency] = useState(1);
  const [makeJobsCap, setMakeJobsCap] = useState(4);
  const [status, setStatus] = useState<RunnerNode['status']>('ONLINE');
  const [queues, setQueues] = useState<string[]>([]);

  const isAdmin = userRole === 'admin';

  useEffect(() => {
    if (!editingNode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEditingNode(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingNode]);

  const openEdit = (node: RunnerNode) => {
    setEditingNode(node);
    setConcurrency(node.maxConcurrency);
    setMakeJobsCap(node.makeJobsCap);
    setStatus(node.status);
    setQueues([...node.queues]);
  };

  const toggleQueue = (q: string) => {
    setQueues((prev) => (prev.includes(q) ? prev.filter((item) => item !== q) : [...prev, q]));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingNode) return;
    onUpdateNode(editingNode.nodeId, {
      maxConcurrency: concurrency,
      makeJobsCap,
      status,
      queues,
    });
    setEditingNode(null);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-zinc-500">
          当前已注册节点 <strong className="font-mono text-zinc-900">{nodes.length}</strong> 台
          {!isAdmin && (
            <span className="ml-2 rounded bg-zinc-100 px-2 py-0.5 font-mono text-[11px] text-zinc-600">
              切换为 admin 角色可编辑节点并发与编译核数
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => setShowScaleGuide(!showScaleGuide)}
          className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
        >
          {showScaleGuide ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          <PlusCircle className="h-3.5 w-3.5 text-zinc-500" />
          <span>接入新节点</span>
        </button>
      </div>

      {showScaleGuide && (
        <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-4 text-xs text-zinc-200">
          <div className="mb-2 font-medium text-zinc-100">在新内网机器导入镜像并注册到当前集群</div>
          <pre className="overflow-x-auto font-mono text-[11px] leading-5 text-emerald-300">
{`docker load -i autofix-worker-py312.tar
# .env: BROKER_URL=valkey://<control-host>:6379/0  WORKER_CONCURRENCY=1  MAKE_JOBS=4
docker-compose -f docker-compose.runner.yml up -d`}
          </pre>
        </div>
      )}

      <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-zinc-200 text-xs">
            <thead className="bg-zinc-50/80 text-left text-zinc-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">节点</th>
                <th className="px-4 py-2.5 font-medium">职责</th>
                <th className="px-4 py-2.5 font-medium">并发与编译核数</th>
                <th className="px-4 py-2.5 font-medium">ccache</th>
                <th className="px-4 py-2.5 font-medium">队列标签</th>
                <th className="px-4 py-2.5 text-right font-medium">状态</th>
                {isAdmin && <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">操作</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {nodes.map((node) => (
                <tr key={node.nodeId} className="hover:bg-zinc-50/80">
                  <td className="px-4 py-3">
                    <div className="font-mono font-semibold text-zinc-900">{node.nodeId}</div>
                    <div className="font-mono text-[11px] text-zinc-400">{node.hostname}</div>
                  </td>
                  <td className="px-4 py-3 text-zinc-700">{node.roleLabel}</td>
                  <td className="px-4 py-3 font-mono text-zinc-700 tabular-nums">
                    <div>
                      {node.cpuCores}C · 并发 {node.activeTasks}/{node.maxConcurrency}
                    </div>
                    <div className="text-[11px] text-zinc-400">
                      {node.makeJobsCap > 0 ? `make -j${node.makeJobsCap}` : '不承担本地编译'}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-zinc-600 tabular-nums">
                    {node.ccacheEnabled ? node.ccacheHitRate : '-'}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {node.queues.map((q) => (
                        <span
                          key={q}
                          className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] text-zinc-600"
                        >
                          {q}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span
                      className={`inline-flex items-center gap-1.5 font-medium ${
                        node.status === 'BUSY'
                          ? 'text-blue-700'
                          : node.status === 'DRAINING'
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                      }`}
                    >
                      <span
                        className={`h-2 w-2 rounded-full ${
                          node.status === 'BUSY'
                            ? 'bg-blue-600'
                            : node.status === 'DRAINING'
                              ? 'bg-amber-500'
                              : 'bg-emerald-600'
                        }`}
                      />
                      <span>
                        {node.status === 'BUSY'
                          ? '运行中'
                          : node.status === 'DRAINING'
                            ? '已暂停接单'
                            : '在线'}
                      </span>
                    </span>
                    <div className="font-mono text-[11px] text-zinc-400">{node.lastHeartbeat}</div>
                  </td>
                  {isAdmin && (
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openEdit(node)}
                        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                      >
                        <Pencil className="h-3 w-3 shrink-0" />
                        <span>编辑</span>
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {editingNode && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setEditingNode(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/40 p-4"
        >
          <div className="w-full max-w-md rounded-lg border border-zinc-200 bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900">
                  编辑节点配置 · {editingNode.nodeId}
                </h3>
                <p className="font-mono text-[11px] text-zinc-500">{editingNode.hostname}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingNode(null)}
                className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-medium text-zinc-700">单机并发上限</label>
                  <input
                    type="number"
                    min={1}
                    max={8}
                    value={concurrency}
                    onChange={(e) => setConcurrency(Number(e.target.value) || 1)}
                    className="w-full rounded-md border border-zinc-300 px-3 py-1.5 font-mono focus:border-zinc-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-zinc-700">编译核数 (make -j)</label>
                  <input
                    type="number"
                    min={0}
                    max={editingNode.cpuCores}
                    value={makeJobsCap}
                    onChange={(e) => setMakeJobsCap(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full rounded-md border border-zinc-300 px-3 py-1.5 font-mono focus:border-zinc-900 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-medium text-zinc-700">调度状态</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as RunnerNode['status'])}
                  className="w-full rounded-md border border-zinc-300 px-3 py-1.5 focus:border-zinc-900 focus:outline-none"
                >
                  <option value="ONLINE">在线（正常接单）</option>
                  <option value="BUSY">运行中</option>
                  <option value="DRAINING">维护排水（暂停接新任务）</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 block font-medium text-zinc-700">可承接任务队列</label>
                <div className="grid grid-cols-2 gap-2">
                  {ALL_QUEUE_OPTIONS.map((q) => (
                    <label
                      key={q.id}
                      className="flex cursor-pointer items-center gap-2 rounded-md border border-zinc-200 px-2.5 py-1.5 hover:bg-zinc-50"
                    >
                      <input
                        type="checkbox"
                        checked={queues.includes(q.id)}
                        onChange={() => toggleQueue(q.id)}
                        className="rounded border-zinc-300 text-zinc-900"
                      />
                      <span className="text-[11px] text-zinc-700">{q.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-zinc-100 pt-3">
                <button
                  type="button"
                  onClick={() => setEditingNode(null)}
                  className="rounded-md border border-zinc-200 px-3.5 py-1.5 font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-zinc-900 px-4 py-1.5 font-medium text-white hover:bg-zinc-800"
                >
                  保存配置
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
