import { getContainerRuntimeClient } from 'testcontainers';
import { applyTestcontainersEnvironment } from '../scripts/test-images.js';

const START_ATTEMPTS = 3;

export interface Service<T> {
  readonly value: T;
  stop(): Promise<void>;
}


let dockerCheck: Promise<boolean> | undefined;

export function isContinuousIntegration(): boolean {
  return process.env['CI'] === 'true';
}

export function dockerAvailable(): Promise<boolean> {
  dockerCheck ??= (async () => {
    applyTestcontainersEnvironment();
    try {
      await getContainerRuntimeClient();
      return true;
    } catch {
      return false;
    }
  })();
  return dockerCheck;
}

async function startWithRetry<T>(start: () => Promise<Service<T>>): Promise<Service<T>> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= START_ATTEMPTS; attempt += 1) {
    try {
      return await start();
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

export async function acquire<T>(
  name: string,
  override: T | undefined,
  start: () => Promise<Service<T>>,
): Promise<Service<T> | undefined> {
  if (override !== undefined) return { value: override, stop: async () => undefined };
  if (await dockerAvailable()) return startWithRetry(start);
  if (isContinuousIntegration()) {
    throw new Error(`${name} needs Docker or an ARCHINEST_TEST_* override, and CI=true forbids skipping`);
  }
  return undefined;
}

export function environmentValue(name: string): string | undefined {
  const value = process.env[name];
  return value === undefined || value === '' ? undefined : value;
}
