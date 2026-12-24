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

interface TimeoutDetails {
  received: number;
  blockFor: number;
  isDataPresent: number | boolean;
  writeType: string;
}

function isRetryable(error: unknown, idempotent: boolean): boolean {
  if (error instanceof driver.errors.OperationTimedOutError) return idempotent;
  if (error instanceof driver.errors.ResponseError) return isRetryableResponse(error.code, error, idempotent);
  const isConnectionLoss = (error as { isSocketError?: boolean } | undefined)?.isSocketError === true;
  return isConnectionLoss && idempotent;
}

function isRetryableResponse(code: number, error: unknown, idempotent: boolean): boolean {
  const codes = driver.types.responseErrorCodes;
  const details = error as TimeoutDetails;
  if (code === codes.unavailableException) return true;
  if (code === codes.readTimeout) return details.received >= details.blockFor && !details.isDataPresent;
  if (code === codes.writeTimeout) return details.writeType === 'BATCH_LOG';
  const requestErrors: number[] = [codes.overloaded, codes.isBootstrapping, codes.serverError, codes.truncateError];
  return idempotent && requestErrors.includes(code);
}
