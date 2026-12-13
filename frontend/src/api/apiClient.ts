import { INITIAL_GLOBAL_POLICY } from '../data/seedData';
import type {
  AuthUser,
  CreateRunPayload,
  GlobalPipelinePolicy,
  HumanActionType,
  PipelineRun,
  RunnerNode,
  StageKey,
  UserRole,
} from '../types/pipeline';
import { getAppConfig } from './config';
import type { PipelineStore, PipelineStoreSnapshot } from './store';

type Listener = () => void;

class ApiPipelineClient implements PipelineStore {
  private snapshot: PipelineStoreSnapshot = {
    runs: [],
    globalPolicy: structuredClone(INITIAL_GLOBAL_POLICY),
    nodes: [],
    currentUser: {
      id: 'emp-1024',
      employeeNo: 'E1024',
      name: '张工',
      role: 'reviewer',
    },
    lastError: null,
  };

  private listeners = new Set<Listener>();
  private initialized = false;
  private activeRunId: string | null = null;
  private globalSource: EventSource | null = null;
  private runSource: EventSource | null = null;

  private get baseUrl(): string {
    return getAppConfig().apiBaseUrl.replace(/\/+$/, '');
  }

  private emit() {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private setError(message: string | null) {
    this.snapshot = { ...this.snapshot, lastError: message };
    this.emit();
  }

  clearError() {
    if (this.snapshot.lastError !== null) {
      this.setError(null);
    }
  }

  getSnapshot(): PipelineStoreSnapshot {
    if (!this.initialized) {
      this.initialized = true;
      void this.bootstrap();
    }
    return this.snapshot;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    if (!this.initialized) {
      this.initialized = true;
      void this.bootstrap();
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const cfg = getAppConfig();
    const headers = new Headers(init.headers);
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (cfg.enableMockRoleSwitch) {
      headers.set('X-Demo-Role', this.snapshot.currentUser.role);
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers,
    });

    if (!res.ok) {
      let detail = `请求失败 (${res.status})`;
      try {
        const data = (await res.json()) as { detail?: string };
        if (data.detail) detail = data.detail;
      } catch {
        // ignore JSON parse error on non-JSON response
      }
      this.setError(detail);
      throw new Error(detail);
    }

    if (this.snapshot.lastError) {
      this.snapshot = { ...this.snapshot, lastError: null };
    }
    return (await res.json()) as T;
  }

  private async bootstrap() {
    try {
      const [me, runs, policy, nodes] = await Promise.all([
        this.request<AuthUser>('/auth/me'),
        this.request<PipelineRun[]>('/runs'),
        this.request<GlobalPipelinePolicy>('/policies/global'),
        this.request<RunnerNode[]>('/nodes'),
      ]);
      this.snapshot = {
        ...this.snapshot,
        currentUser: me,
        runs,
        globalPolicy: policy,
        nodes,
        lastError: null,
      };
      this.emit();
      this.connectGlobalStream();
      if (this.activeRunId) {
        this.connectRunStream(this.activeRunId);
      }
    } catch {
      // Error already captured in snapshot.lastError
    }
  }

  private upsertRun(updated: PipelineRun) {
    const exists = this.snapshot.runs.some((r) => r.id === updated.id);
    const nextRuns = exists
      ? this.snapshot.runs.map((r) => (r.id === updated.id ? updated : r))
      : [updated, ...this.snapshot.runs];
    this.snapshot = { ...this.snapshot, runs: nextRuns };
    this.emit();
  }

  private connectGlobalStream() {
    if (typeof EventSource === 'undefined' || this.globalSource) return;
    const es = new EventSource(`${this.baseUrl}/stream`);
    es.addEventListener('run_updated', (ev) => {
      try {
        const run = JSON.parse((ev as MessageEvent).data) as PipelineRun;
        this.upsertRun(run);
      } catch {
        // ignore malformed event
      }
    });
    es.addEventListener('policy_updated', (ev) => {
      try {
        const policy = JSON.parse((ev as MessageEvent).data) as GlobalPipelinePolicy;
        this.snapshot = { ...this.snapshot, globalPolicy: policy };
        this.emit();
      } catch {
        // ignore
      }
    });
    es.addEventListener('nodes_updated', (ev) => {
      try {
        const nodes = JSON.parse((ev as MessageEvent).data) as RunnerNode[];
        this.snapshot = { ...this.snapshot, nodes };
        this.emit();
      } catch {
        // ignore
      }
    });
    this.globalSource = es;
  }

  private connectRunStream(runId: string) {
    if (typeof EventSource === 'undefined') return;
    if (this.runSource) {
      this.runSource.close();
      this.runSource = null;
    }
    const es = new EventSource(`${this.baseUrl}/runs/${encodeURIComponent(runId)}/stream`);
    const handleRunPayload = (ev: Event) => {
      try {
        const run = JSON.parse((ev as MessageEvent).data) as PipelineRun;
        this.upsertRun(run);
      } catch {
        // ignore
      }
    };
    es.addEventListener('snapshot', handleRunPayload);
    es.addEventListener('run_updated', handleRunPayload);
    this.runSource = es;
  }

  setActiveRunId(runId: string | null) {
    if (this.activeRunId === runId) return;
    this.activeRunId = runId;
    if (!runId) {
      if (this.runSource) {
        this.runSource.close();
        this.runSource = null;
      }
      return;
    }
    if (this.initialized) {
      this.connectRunStream(runId);
    }
  }

  async setUserRole(role: UserRole) {
    const names: Record<UserRole, string> = {
      viewer: '王工 (viewer)',
      reviewer: '张工 (reviewer)',
      admin: '陈工 (admin)',
    };
    this.snapshot = {
      ...this.snapshot,
      currentUser: {
        ...this.snapshot.currentUser,
        role,
        name: names[role],
      },
    };
    this.emit();
    try {
      const me = await this.request<AuthUser>('/auth/me');
      this.snapshot = { ...this.snapshot, currentUser: me };
      this.emit();
    } catch {
      // keep optimistic role label
    }
  }

  async createRun(payload: CreateRunPayload): Promise<PipelineRun> {
    const created = await this.request<PipelineRun>('/runs', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    this.upsertRun(created);
    return created;
  }

  async toggleRunStageGate(runId: string, stageKey: StageKey) {
    const updated = await this.request<PipelineRun>(
      `/runs/${encodeURIComponent(runId)}/gates/${encodeURIComponent(stageKey)}`,
      { method: 'PATCH', body: JSON.stringify({}) },
    );
    this.upsertRun(updated);
  }

  async toggleExtensionStages(runId: string, enabled: boolean) {
    const updated = await this.request<PipelineRun>(
      `/runs/${encodeURIComponent(runId)}/extensions`,
      {
        method: 'PATCH',
        body: JSON.stringify({ showExtensionStages: enabled }),
      },
    );
    this.upsertRun(updated);
  }

  async performHumanAction(
    runId: string,
    stageKey: StageKey,
    actionType: HumanActionType,
    payload: { comment?: string; patchContent?: string; holdWorkspace?: boolean } = {},
  ) {
    const updated = await this.request<PipelineRun>(
      `/runs/${encodeURIComponent(runId)}/stages/${encodeURIComponent(stageKey)}/actions`,
      {
        method: 'POST',
        body: JSON.stringify({
          actionType,
          comment: payload.comment,
          patchContent: payload.patchContent,
          holdWorkspace: payload.holdWorkspace,
        }),
      },
    );
    this.upsertRun(updated);
  }

  async fastForwardJenkins(runId: string, forceClean = false) {
    const updated = await this.request<PipelineRun>(
      `/runs/${encodeURIComponent(runId)}/mock/fast-forward-jenkins`,
      {
        method: 'POST',
        body: JSON.stringify({ forceClean }),
      },
    );
    this.upsertRun(updated);
  }

  async simulateMrMerged(runId: string) {
    const updated = await this.request<PipelineRun>(
      `/runs/${encodeURIComponent(runId)}/mock/simulate-mr-merged`,
      { method: 'POST' },
    );
    this.upsertRun(updated);
  }

  async updateGlobalPolicy(updated: GlobalPipelinePolicy) {
    const saved = await this.request<GlobalPipelinePolicy>('/policies/global', {
      method: 'PUT',
      body: JSON.stringify(updated),
    });
    this.snapshot = { ...this.snapshot, globalPolicy: saved };
    this.emit();
  }

  async updateRunnerNode(
    nodeId: string,
    patch: Partial<Pick<RunnerNode, 'maxConcurrency' | 'makeJobsCap' | 'queues' | 'status'>>,
  ) {
    const updatedNode = await this.request<RunnerNode>(`/nodes/${encodeURIComponent(nodeId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    this.snapshot = {
      ...this.snapshot,
      nodes: this.snapshot.nodes.map((n) => (n.nodeId === nodeId ? updatedNode : n)),
    };
    this.emit();
  }
}

export const apiClient = new ApiPipelineClient();

export function getPipelineStore(): PipelineStore {
  return getAppConfig().dataSource === 'api' ? apiClient : mockEngineProxy();
}

import { mockEngine } from './mockEngine';

function mockEngineProxy(): PipelineStore {
  return mockEngine;
}
