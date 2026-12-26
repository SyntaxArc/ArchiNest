import { randomBytes } from 'node:crypto';
import * as core from '@archinest/core';
import { BaseConfig, BaseError } from '@archinest/core';
import type { ErrorDetails, ErrorOptions } from '@archinest/core';

export function uniqueName(prefix: string): string {
  return `${prefix}-${randomBytes(4).toString('hex')}`;
}

export async function sleep(milliseconds: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export async function eventually<T>(
  probe: () => Promise<T | undefined> | T | undefined,
  options: { timeoutMs?: number; intervalMs?: number; description?: string } = {},
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 10_000;
  const intervalMs = options.intervalMs ?? 100;
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  for (;;) {
    try {
      const value = await probe();
      if (value !== undefined) return value;
    } catch (error) {
      lastError = error;
    }
    if (Date.now() >= deadline) {
      const reason = lastError instanceof Error ? `: ${lastError.message}` : '';
      throw new Error(`${options.description ?? 'condition'} was not met within ${timeoutMs}ms${reason}`);
    }
    await sleep(intervalMs);
  }
}

export async function captureError(action: () => unknown): Promise<unknown> {
  try {
    await action();
  } catch (error) {
    return error;
  }
  return undefined;
}

export function errorName(error: unknown): string {
  return error instanceof Error ? error.constructor.name : typeof error;
}

export type DomainErrorConstructor = (new (details?: ErrorDetails, options?: ErrorOptions) => BaseError) & {
  readonly messageEn: string;
  readonly messageFa: string;
  readonly code: string;
  readonly httpStatus: number;
};

export function domainErrorNames(): string[] {
  return Object.entries(core)
    .filter(([, value]) => typeof value === 'function' && value.prototype instanceof BaseError)
    .map(([name]) => name)
    .sort();
}

export function domainErrorClass(name: string): DomainErrorConstructor {
  const found = (core as unknown as Record<string, unknown>)[name];
  if (typeof found !== 'function' || !(found.prototype instanceof BaseError)) {
    throw new Error(`${name} is not a BaseError subclass exported by @archinest/core`);
  }
  return found as DomainErrorConstructor;
}

export function createDomainError(name: string, details?: ErrorDetails, options?: ErrorOptions): BaseError {
  if (name === 'InvalidPasswordError') {
    const requirements = (details?.['requirements'] as string[] | undefined) ?? ['a digit'];
    return new core.InvalidPasswordError(requirements, options);
  }
  return new (domainErrorClass(name))(details, options);
}

export class BillingSection {
  CURRENCY = 'USD';
  RETRIES = 3;

  validate(): string[] {
    return this.RETRIES < 0 ? ['BILLING__RETRIES must not be negative'] : [];
  }
}

export class FeatureConfig extends BaseConfig {}

export class DerivedConfig extends BaseConfig {
  override customize(): void {
    this.APP_NAME = `${this.POSTGRES.DATABASE}-service`;
  }
}

export class BillingConfig extends BaseConfig {
  BILLING = new BillingSection();
}


export const CONFIG_CLASSES = {
  plain: FeatureConfig,
  derived: DerivedConfig,
  billing: BillingConfig,
} as const;

export type ConfigKind = keyof typeof CONFIG_CLASSES;

export function parseSettings(text: string): Record<string, string> {
  const settings: Record<string, string> = {};
  for (const pair of text.split(';')) {
    const entry = pair.trim();
    if (entry === '') continue;
    const separator = entry.indexOf('=');
    settings[entry.slice(0, separator)] = entry.slice(separator + 1);
  }
  return settings;
}

export function configIssues(env: Record<string, string>): readonly string[] {
  try {
    FeatureConfig.load({ env });
    return [];
  } catch (error) {
    if (error instanceof core.ConfigError) return error.issues;
    throw error;
  }
}

export function settingAt(config: object, path: string): string {
  let cursor: unknown = config;
  for (const segment of path.split('.')) cursor = (cursor as Record<string, unknown>)[segment];
  return Array.isArray(cursor) ? cursor.join(',') : String(cursor);
}
