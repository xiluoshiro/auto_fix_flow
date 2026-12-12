import { ChevronDown, ChevronRight, PlusCircle } from 'lucide-react';
import { useState } from 'react';
import type { RunnerNode } from '../types/pipeline';

interface NodesPageProps {
  nodes: RunnerNode[];
}

export function NodesPage({ nodes }: NodesPageProps) {
  const [showScaleGuide, setShowScaleGuide] = useState(false);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-zinc-500">
          当前在线构建与执行节点 <strong className="font-mono text-zinc-900">{nodes.length}</strong> 台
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
                <th className="px-4 py-2.5 font-medium">规格与并发</th>
                <th className="px-4 py-2.5 font-medium">ccache</th>
                <th className="px-4 py-2.5 font-medium">队列标签</th>
                <th className="px-4 py-2.5 text-right font-medium">状态</th>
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
                      {node.cpuCores}C · 槽位 {node.activeTasks}/{node.maxConcurrency}
                    </div>
                    {node.makeJobsCap > 0 && (
                      <div className="text-[11px] text-zinc-400">make -j{node.makeJobsCap}</div>
                    )}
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
                        node.status === 'BUSY' ? 'text-blue-700' : 'text-emerald-700'
                      }`}
                    >
                      <span
                        className={`h-2 w-2 rounded-full ${
                          node.status === 'BUSY' ? 'bg-blue-600' : 'bg-emerald-600'
                        }`}
                      />
                      <span>{node.status === 'BUSY' ? '忙碌' : '在线'}</span>
                    </span>
                    <div className="font-mono text-[11px] text-zinc-400">{node.lastHeartbeat}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
