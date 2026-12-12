import type { AppConfig } from '../types/pipeline';

declare global {
  interface Window {
    __APP_CONFIG__?: Partial<AppConfig>;
  }
}

const DEFAULT_CONFIG: AppConfig = {
  appTitle: 'AutoFixFlow',
  apiBaseUrl: '/api/v1',
  dataSource: 'mock',
  enableMockTrigger: true,
  enableMockRoleSwitch: true,
  gitWebBaseUrl: 'https://git.internal.local',
  jenkinsWebBaseUrl: 'https://jenkins.internal.local',
};

export function getAppConfig(): AppConfig {
  const runtime = typeof window !== 'undefined' ? window.__APP_CONFIG__ : undefined;
  return {
    ...DEFAULT_CONFIG,
    ...(runtime ?? {}),
  };
}
