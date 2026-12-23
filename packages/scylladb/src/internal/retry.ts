import type { ScyllaDBRetryConfigSection } from '@archinest/core';
import { driver } from './driver.js';

export class ScyllaDBRetryPolicy extends driver.policies.retry.FallthroughRetryPolicy {
  constructor(private readonly config: ScyllaDBRetryConfigSection) {
    super();
  }

  delayFor(error: unknown, retry: number, idempotent: boolean): number | undefined {
    if (this.config.POLICY === 'FALLTHROUGH' || retry >= this.config.MAX_NUM_RETRIES) return undefined;
    if (!isRetryable(error, idempotent)) return undefined;
    return Math.min(this.config.MIN_INTERVAL * 2 ** retry, this.config.MAX_INTERVAL) * 1000;
  }
}

function isRetryable(error: unknown, idempotent: boolean): boolean {
  const codes = driver.types.responseErrorCodes;
  if (error instanceof driver.errors.OperationTimedOutError) return idempotent;
  if (!(error instanceof driver.errors.ResponseError)) return false;
  const code: number = error.code;
  if (code === codes.unavailableException || code === codes.readTimeout) return true;
  const requestErrors: number[] = [codes.writeTimeout, codes.overloaded, codes.serverError, codes.truncateError];
  return idempotent && requestErrors.includes(code);
}
