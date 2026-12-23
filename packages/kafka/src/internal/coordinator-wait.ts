import { setTimeout as sleep } from 'node:timers/promises';
import { isCoordinatorNotReady } from './error-mapping.js';

const MAX_BACKOFF_MS = 1000;

export interface CoordinatorWait {
  timeoutMs: number;
  backoffMs: number;
  abandoned?: () => boolean;
}

export function backoffDelay(baseMs: number, attempt: number): number {
  return Math.min(baseMs * 2 ** (attempt - 1), Math.max(baseMs, MAX_BACKOFF_MS));
}

export async function whenCoordinatorReady<T>(operation: () => Promise<T>, wait: CoordinatorWait): Promise<T> {
  const deadline = Date.now() + wait.timeoutMs;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      const delay = backoffDelay(wait.backoffMs, attempt);
      if (!isCoordinatorNotReady(error) || wait.abandoned?.() === true || Date.now() + delay >= deadline) throw error;
      await sleep(delay);
    }
  }
}
