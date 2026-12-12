export type CoreStageKey =
  | 'intake'
  | 'reproduce_t_version'
  | 'build_and_fix'
  | 'targeted_check'
  | 'jenkins_full_ci'
  | 'create_mr'
  | 'post_merge_sync';

export type ExtensionStageKey = 'ai_code_review' | 'ticket_auto_fill';

export type StageKey = CoreStageKey | ExtensionStageKey;

export type StageStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'WAITING_EXTERNAL'
  | 'WAITING_HUMAN'
  | 'PASSED'
  | 'FAILED'
  | 'ABORTED'
  | 'SKIPPED';

export type RunStatus =
  | 'RUNNING'
  | 'WAITING_EXTERNAL'
  | 'WAITING_HUMAN'
  | 'COMPLETED'
  | 'FAILED'
  | 'ABORTED';

export type GateMode = 'AUTO' | 'MANUAL';

export type UserRole = 'viewer' | 'reviewer' | 'admin';

export type HumanActionType =
  | 'APPROVE'
  | 'INTERVENE_STEER'
  | 'REJECT_WITH_FEEDBACK'
  | 'OVERRIDE_PATCH'
  | 'ROLLBACK_TO_FIX'
  | 'ABORT'
  | 'TOGGLE_GATE';

export type DemoScenario = 'A_SMOOTH' | 'B_AI_DRIFT_STEER' | 'C_JENKINS_REGRESSION';

export interface StageDefinition {
  key: StageKey;
  order: number;
  title: string;
  shortTitle: string;
  description: string;
  isExtension?: boolean;
}

export const STAGE_DEFINITIONS: StageDefinition[] = [
  {
    key: 'intake',
    order: 1,
    title: '建单解析',
    shortTitle: '建单解析',
    description: '解析问题单、T 版本号、上下游仓库分支与历史相似缺陷参考。',
  },
  {
    key: 'reproduce_t_version',
    order: 2,
    title: '环境复现',
    shortTitle: '环境复现',
    description: '拉起目标 T 版本容器执行复现脚本，并通过 gdb-cli 采集堆栈快照。',
  },
  {
    key: 'build_and_fix',
    order: 3,
    title: '编译修复',
    shortTitle: '编译修复',
    description: '构建开发分支、定位根因生成补丁，重编译并复核原始问题已解决。',
  },
  {
    key: 'targeted_check',
    order: 4,
    title: '定向验证',
    shortTitle: '定向验证',
    description: '按部署形态筛选强相关测试用例，在编译目录执行定向测试命令。',
  },
  {
    key: 'jenkins_full_ci',
    order: 5,
    title: '全量 CI',
    shortTitle: '全量 CI',
    description: '推送 commit 至 Fork 分支触发全量 Jenkins 流水线并归因基线差异。',
  },
  {
    key: 'create_mr',
    order: 6,
    title: '创建 Draft MR',
    shortTitle: '创建 Draft MR',
    description: '推送正式修复分支并向上游主仓创建 Draft MR（绝不自动合入）。',
  },
  {
    key: 'post_merge_sync',
    order: 7,
    title: '合入同步',
    shortTitle: '合入同步',
    description: '待 MR 合入后，将最终改动经验同步回流至历史知识库。',
  },
  {
    key: 'ai_code_review',
    order: 8,
    title: '代码检视',
    shortTitle: '代码检视',
    description: '自动拉取最新提交并 cherry-pick MR，逐条检视 diffs 并回写结果。',
    isExtension: true,
  },
  {
    key: 'ticket_auto_fill',
    order: 9,
    title: '单据回填',
    shortTitle: '单据回填',
    description: '根据定位结论与验证结果自动回填问题单归属与影响字段。',
    isExtension: true,
  },
];

export function getStageTitle(stageKey: StageKey): string {
  return STAGE_DEFINITIONS.find((d) => d.key === stageKey)?.title ?? stageKey;
}

export interface ChangedFileEntry {
  status: 'M' | 'A' | 'D' | 'R';
  path: string;
}

export interface CMakeDecision {
  needCmake: boolean;
  reason: string;
  estimatedMinutes: number;
  changedFiles: ChangedFileEntry[];
}

export interface LogLine {
  id: string;
  ts: string;
  level: 'INFO' | 'WARN' | 'ERROR' | 'GDB' | 'MAKE' | 'CI' | 'HUMAN';
  text: string;
}

export interface GdbSnapshot {
  signal: string;
  processName: string;
  pid: number;
  threadSummary: string;
  backtrace: string[];
  locals: Record<string, string>;
}

export interface TargetedCheckCase {
  name: string;
  suitePath: string;
  matchedBy: string;
  status: 'PASS' | 'FAIL';
  durationSec: number;
}

export interface JenkinsDiffCase {
  caseName: string;
  suite: string;
  baselineResult: 'PASS' | 'FAIL';
  mrResult: 'PASS' | 'FAIL';
  verdict: 'FLAKY' | 'CODE_REGRESSION';
  kbMatch?: string;
  diffSnippet: string;
  aiReason: string;
}

export interface JenkinsStatusInfo {
  jobName: string;
  buildNumber: number;
  buildUrl: string;
  baselineBranch: string;
  mrForkBranch: string;
  elapsedMinutes: number;
  estimatedTotalMinutes: number;
  pollIntervalMinutes: number;
  nextPollInMinutes: number;
  buildSlotReleased: boolean;
  externalState: 'QUEUED' | 'RUNNING' | 'COMPLETED_DIFFS' | 'COMPLETED_CLEAN';
  diffCases: JenkinsDiffCase[];
}

export interface JudgeResult {
  title: string;
  verdict: string;
  confidenceNote: string;
  summary: string;
  kbReferences: { kb: 'KB-1' | 'KB-2'; refId: string; title: string; snippet: string }[];
  recommendations: string[];
}

export interface WorkspaceHoldInfo {
  held: boolean;
  nodeHost: string;
  containerId: string;
  workspacePath: string;
  buildDir: string;
}

export interface StageAttempt {
  attempt: number;
  status: StageStatus;
  startedAt: string;
  finishedAt?: string;
  durationLabel?: string;
  runnerNode?: string;
  logs: LogLine[];
  patchContent?: string;
  isColdBuild?: boolean;
  humanFeedback?: string;
  workspaceHold?: WorkspaceHoldInfo;
  gdbSnapshot?: GdbSnapshot;
  targetedCheckCommand?: string;
  targetedCases?: TargetedCheckCase[];
  jenkinsInfo?: JenkinsStatusInfo;
  judge?: JudgeResult;
  mrInfo?: {
    mrNumber: string;
    title: string;
    upstreamTarget: string;
    forkSource: string;
    url: string;
    bodyMarkdown: string;
    merged: boolean;
  };
}

export interface StageExecution {
  stageKey: StageKey;
  status: StageStatus;
  gateMode: GateMode;
  currentAttempt: number;
  attempts: StageAttempt[];
}

export interface HumanActionRecord {
  id: string;
  stageKey: StageKey;
  attempt: number;
  operatorId: string;
  operatorName: string;
  operatorRole: UserRole;
  actionType: HumanActionType;
  comment: string;
  createdAt: string;
}

export interface RepoPolicy {
  repoKey: string;
  repoUrl: string;
  forkRepoUrl: string;
  defaultBaseBranch: string;
  defaultDeploymentTopology: string;
  availableTopologies: string[];
  defaultImage: string;
  makeCheckTarget: string;
  runnerLabel: string;
  makeJobs: number;
  maxNodeConcurrency: number;
  enableImBotNotify: boolean;
  imBotChannel: string;
  enableExtensionStages: boolean;
  stageGates: Record<StageKey, GateMode>;
  updatedBy: string;
  updatedAt: string;
}

export interface PipelineRun {
  id: string;
  ticketId: string;
  title: string;
  repoKey: string;
  repoUrl: string;
  forkRepoUrl: string;
  baseBranch: string;
  forkBranch: string;
  tVersion: string;
  deploymentTopology: string;
  moduleHint?: string;
  description: string;
  errorExcerpt: string;
  creatorId: string;
  creatorName: string;
  scenario: DemoScenario;
  status: RunStatus;
  currentStage: StageKey;
  showExtensionStages: boolean;
  policySnapshot: Record<StageKey, GateMode>;
  stages: Record<StageKey, StageExecution>;
  humanActions: HumanActionRecord[];
  mrUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RunnerNode {
  nodeId: string;
  hostname: string;
  roleLabel: string;
  cpuModel: string;
  cpuCores: number;
  dockerVersion: string;
  queues: string[];
  maxConcurrency: number;
  activeTasks: number;
  makeJobsCap: number;
  ccacheEnabled: boolean;
  ccacheHitRate: string;
  status: 'ONLINE' | 'BUSY' | 'DRAINING';
  lastHeartbeat: string;
}

export interface AuthUser {
  id: string;
  employeeNo: string;
  name: string;
  role: UserRole;
}

export interface CreateRunPayload {
  ticketId: string;
  title: string;
  repoKey: string;
  baseBranch: string;
  tVersion: string;
  deploymentTopology: string;
  moduleHint?: string;
  description: string;
  errorExcerpt: string;
  scenario: DemoScenario;
  showExtensionStages: boolean;
  stageGates: Record<StageKey, GateMode>;
}

export interface AppConfig {
  appTitle: string;
  apiBaseUrl: string;
  dataSource: 'mock' | 'api';
  enableMockTrigger: boolean;
  enableMockRoleSwitch: boolean;
  gitWebBaseUrl: string;
  jenkinsWebBaseUrl: string;
}
