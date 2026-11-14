import { Inject, Injectable } from '@nestjs/common';
import type { HealthIndicator, HealthIndicatorResult, HealthStatus } from './health-indicator.js';

export const HEALTH_REGISTRY = Symbol('ARCHINEST_HEALTH_REGISTRY');

export interface HealthRegistry {
  liveness: readonly HealthIndicator[];
  readiness: readonly HealthIndicator[];
  timeoutMs: number;
  exposeErrors: boolean;
}

export interface HealthCheckEntry {
  status: HealthStatus;
  latency_ms: number;
  details?: Record<string, unknown>;
  error?: string;
}

export interface HealthReport {
  status: HealthStatus;
  checks: Record<string, HealthCheckEntry>;
}

class IndicatorTimeoutError extends Error {
  constructor(name: string, timeoutMs: number) {
    super(`health indicator ${name} exceeded ${timeoutMs}ms`);
    this.name = 'IndicatorTimeoutError';
  }
}

async function runWithTimeout(
  indicator: HealthIndicator,
  timeoutMs: number,
): Promise<HealthIndicatorResult> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new IndicatorTimeoutError(indicator.name, timeoutMs)), timeoutMs);
  });
  try {
    return await Promise.race([Promise.resolve().then(() => indicator.check()), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

@Injectable()
export class HealthService {
  constructor(@Inject(HEALTH_REGISTRY) private readonly registry: HealthRegistry) {}

  liveness(): Promise<HealthReport> {
    return this.run(this.registry.liveness);
  }

  readiness(): Promise<HealthReport> {
    return this.run(this.registry.readiness);
  }

  private async run(indicators: readonly HealthIndicator[]): Promise<HealthReport> {
    const entries = await Promise.all(indicators.map((indicator) => this.runOne(indicator)));
    const checks: Record<string, HealthCheckEntry> = {};
    for (const [name, entry] of entries) checks[name] = entry;
    const status: HealthStatus = entries.every(([, entry]) => entry.status === 'up') ? 'up' : 'down';
    return { status, checks };
  }

  private async runOne(indicator: HealthIndicator): Promise<[string, HealthCheckEntry]> {
    const started = performance.now();
    const elapsed = (): number => Math.round((performance.now() - started) * 1000) / 1000;
    try {
      const result = await runWithTimeout(indicator, this.registry.timeoutMs);
      const entry: HealthCheckEntry = { status: result.status, latency_ms: elapsed() };
      if (result.details !== undefined) entry.details = result.details;
      return [indicator.name, entry];
    } catch (error) {
      const entry: HealthCheckEntry = { status: 'down', latency_ms: elapsed() };
      if (this.registry.exposeErrors) entry.error = error instanceof Error ? error.message : String(error);
      else entry.error = error instanceof Error ? error.name : 'Error';
      return [indicator.name, entry];
    }
  }
}
