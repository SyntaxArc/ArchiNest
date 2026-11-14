export type HealthStatus = 'up' | 'down';

export interface HealthDetail {
  status: HealthStatus;
  latencyMs?: number;
  code?: string;
  message?: string;
}

export type HealthResult = Record<string, HealthDetail>;

export const DEFAULT_HEALTH_KEY = 'database';
export const DEFAULT_HEALTH_TIMEOUT_MS = 3000;
