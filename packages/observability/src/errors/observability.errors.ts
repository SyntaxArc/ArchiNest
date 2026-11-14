import { BaseError, InternalError } from '@archinest/core';
import type { ErrorDetails, ErrorOptions } from '@archinest/core';

export class ObservabilityError extends InternalError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super(details, { message: 'Observability failure', code: 'OBSERVABILITY_ERROR', ...options });
  }
}

export class ObservabilityStartError extends ObservabilityError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super(details, { message: 'Observability SDK failed to start', code: 'OBSERVABILITY_START_FAILED', ...options });
  }
}

export class HealthCheckFailedError extends BaseError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super({ code: 'HEALTH_CHECK_FAILED', httpStatus: 503, message: 'Service is not ready' }, details, options);
  }
}

export function toObservabilityError(error: unknown, details?: ErrorDetails): ObservabilityError {
  if (error instanceof ObservabilityError) return error;
  const message = error instanceof Error ? error.message : String(error);
  return new ObservabilityError(details, { message, cause: error });
}
