import { useEffect, useState } from 'react';
import { getAppConfig } from './api/config';
import { mockEngine } from './api/mockEngine';
import { CreateRunModal } from './components/CreateRunModal';
import { NodesPage } from './pages/NodesPage';
import { PoliciesPage } from './pages/PoliciesPage';
import { RunDetailPage } from './pages/RunDetailPage';
import { RunsListPage } from './pages/RunsListPage';
import type { UserRole } from './types/pipeline';

type NavTab = 'runs' | 'policies' | 'nodes';

interface RouteState {
  nav: NavTab;
  runId: string | null;
}

function parseRouteFromLocation(): RouteState {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/policies') return { nav: 'policies', runId: null };
  if (path === '/nodes') return { nav: 'nodes', runId: null };
  const runMatch = /^\/runs\/([^/]+)$/.exec(path);
  if (runMatch) {
    return { nav: 'runs', runId: decodeURIComponent(runMatch[1]) };
  }
  return { nav: 'runs', runId: null };
}

function buildRoutePath(nav: NavTab, runId: string | null): string {
  if (nav === 'policies') return '/policies';
  if (nav === 'nodes') return '/nodes';
  if (runId) return `/runs/${encodeURIComponent(runId)}`;
  return '/runs';
}

export function App() {
  const config = getAppConfig();
  const [snapshot, setSnapshot] = useState(() => mockEngine.getSnapshot());
  const [route, setRoute] = useState<RouteState>(() => parseRouteFromLocation());
  const [showCreateModal, setShowCreateModal] = useState(false);

  const activeNav = route.nav;
  const selectedRunId = route.runId;

  const navigate = (nav: NavTab, runId: string | null = null) => {
    const nextPath = buildRoutePath(nav, runId);
    if (window.location.pathname !== nextPath) {
      window.history.pushState({ nav, runId }, '', nextPath);
    }
    setRoute({ nav, runId });
  };

  useEffect(() => {
    const onPopState = () => {
      setRoute(parseRouteFromLocation());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    return mockEngine.subscribe(() => {
      setSnapshot(mockEngine.getSnapshot());
    });
  }, []);

  const selectedRun = selectedRunId
    ? snapshot.runs.find((r) => r.id === selectedRunId) ?? null
    : null;

  const waitingCount = snapshot.runs.filter((r) => r.status === 'WAITING_HUMAN').length;

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-zinc-900">
      {/* Slim Single-Line Top Header */}
      <header className="sticky top-0 z-30 h-12 border-b border-zinc-200 bg-white">
        <div className="mx-auto flex h-full max-w-[1920px] items-center justify-between gap-4 px-4 lg:px-6">
          <div className="flex h-full items-center gap-6">
            <button
              type="button"
              onClick={() => navigate('runs', null)}
              className="flex items-center gap-2 text-left"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded bg-zinc-900 font-mono text-[11px] font-bold text-white">
                AF
              </span>
              <span className="text-sm font-semibold tracking-tight text-zinc-950">
                {config.appTitle}
              </span>
            </button>

            <nav className="flex h-full items-center gap-1">
              <button
                type="button"
                onClick={() => navigate('runs', null)}
                className={`relative flex h-full items-center gap-1.5 px-3 text-xs font-medium transition ${
                  activeNav === 'runs'
                    ? 'text-zinc-950'
                    : 'text-zinc-500 hover:text-zinc-900'
                }`}
              >
                <span>任务</span>
                {waitingCount > 0 && (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-800 tabular-nums">
                    {waitingCount}
                  </span>
                )}
                {activeNav === 'runs' && (
                  <span className="absolute inset-x-2 bottom-0 h-0.5 bg-zinc-950" />
                )}
              </button>

              <button
                type="button"
                onClick={() => navigate('policies', null)}
                className={`relative flex h-full items-center px-3 text-xs font-medium transition ${
                  activeNav === 'policies'
                    ? 'text-zinc-950'
                    : 'text-zinc-500 hover:text-zinc-900'
                }`}
              >
                <span>流程策略</span>
                {activeNav === 'policies' && (
                  <span className="absolute inset-x-2 bottom-0 h-0.5 bg-zinc-950" />
                )}
              </button>

              <button
                type="button"
                onClick={() => navigate('nodes', null)}
                className={`relative flex h-full items-center px-3 text-xs font-medium transition ${
                  activeNav === 'nodes'
                    ? 'text-zinc-950'
                    : 'text-zinc-500 hover:text-zinc-900'
                }`}
              >
                <span>构建节点</span>
                {activeNav === 'nodes' && (
                  <span className="absolute inset-x-2 bottom-0 h-0.5 bg-zinc-950" />
                )}
              </button>
            </nav>
          </div>

          <div className="flex items-center gap-2 text-xs">
            {config.dataSource === 'mock' && (
              <span className="inline-flex h-7 items-center rounded-md border border-zinc-200 bg-zinc-50 px-2.5 font-mono text-xs font-medium text-zinc-600">
                Mock
              </span>
            )}

            {config.enableMockRoleSwitch && (
              <select
                aria-label="Switch demo role"
                value={snapshot.currentUser.role}
                onChange={(e) => mockEngine.setUserRole(e.target.value as UserRole)}
                className="h-7 cursor-pointer rounded-md border border-zinc-200 bg-white px-2.5 font-mono text-xs font-medium text-zinc-700 transition hover:border-zinc-300 focus:border-zinc-900 focus:outline-none"
              >
                <option value="viewer">viewer</option>
                <option value="reviewer">reviewer</option>
                <option value="admin">admin</option>
              </select>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-[1920px] px-4 py-5 lg:px-6">
        {selectedRun ? (
          <RunDetailPage
            run={selectedRun}
            userRole={snapshot.currentUser.role}
            onBack={() => navigate('runs', null)}
            onToggleGate={(runId, stageKey) => mockEngine.toggleRunStageGate(runId, stageKey)}
            onToggleExtensions={(runId, enabled) =>
              mockEngine.toggleExtensionStages(runId, enabled)
            }
            onAction={(runId, stageKey, action, payload) =>
              mockEngine.performHumanAction(runId, stageKey, action, payload)
            }
            onFastForwardJenkins={(runId) => mockEngine.fastForwardJenkins(runId)}
            onSimulateMrMerged={(runId) => mockEngine.simulateMrMerged(runId)}
          />
        ) : activeNav === 'runs' ? (
          <RunsListPage
            runs={snapshot.runs}
            enableMockTrigger={config.enableMockTrigger}
            onSelectRun={(runId) => navigate('runs', runId)}
            onOpenCreate={() => setShowCreateModal(true)}
          />
        ) : activeNav === 'policies' ? (
          <PoliciesPage
            globalPolicy={snapshot.globalPolicy}
            userRole={snapshot.currentUser.role}
            onSaveGlobalPolicy={(policy) => mockEngine.updateGlobalPolicy(policy)}
          />
        ) : (
          <NodesPage
            nodes={snapshot.nodes}
            userRole={snapshot.currentUser.role}
            onUpdateNode={(nodeId, patch) => mockEngine.updateRunnerNode(nodeId, patch)}
          />
        )}
      </main>

      {showCreateModal && (
        <CreateRunModal
          globalPolicy={snapshot.globalPolicy}
          enableMockTrigger={config.enableMockTrigger}
          onClose={() => setShowCreateModal(false)}
          onSubmit={(payload) => {
            const created = mockEngine.createRun(payload);
            setShowCreateModal(false);
            navigate('runs', created.id);
          }}
        />
      )}
    </div>
  );
}

export default App;
