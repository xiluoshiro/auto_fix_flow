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

export interface PipelineStoreSnapshot {
  runs: PipelineRun[];
  globalPolicy: GlobalPipelinePolicy;
  nodes: RunnerNode[];
  currentUser: AuthUser;
  lastError?: string | null;
}

export interface PipelineStore {
  getSnapshot(): PipelineStoreSnapshot;
  subscribe(listener: () => void): () => void;
  setActiveRunId(runId: string | null): void;
  clearError(): void;
  setUserRole(role: UserRole): void | Promise<void>;
  createRun(payload: CreateRunPayload): PipelineRun | Promise<PipelineRun>;
  toggleRunStageGate(runId: string, stageKey: StageKey): void | Promise<void>;
  toggleExtensionStages(runId: string, enabled: boolean): void | Promise<void>;
  performHumanAction(
    runId: string,
    stageKey: StageKey,
    actionType: HumanActionType,
    payload?: { comment?: string; patchContent?: string; holdWorkspace?: boolean },
  ): void | Promise<void>;
  fastForwardJenkins(runId: string, forceClean?: boolean): void | Promise<void>;
  simulateMrMerged(runId: string): void | Promise<void>;
  updateGlobalPolicy(updated: GlobalPipelinePolicy): void | Promise<void>;
  updateRunnerNode(
    nodeId: string,
    patch: Partial<Pick<RunnerNode, 'maxConcurrency' | 'makeJobsCap' | 'queues' | 'status'>>,
  ): void | Promise<void>;
}
