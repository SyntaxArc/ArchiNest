import { BaseError } from '@archinest/core';
import type { ErrorDetails, ErrorOptions } from '@archinest/core';

interface ErrorDefaults {
  code: string;
  httpStatus: number;
  message: string;
}

const CACHE_DEFAULTS: ErrorDefaults = { code: 'CACHE_ERROR', httpStatus: 500, message: 'Cache error' };

export class CacheError extends BaseError {
  constructor(details?: ErrorDetails, options?: ErrorOptions, defaults: ErrorDefaults = CACHE_DEFAULTS) {
    super(defaults, details, options);
  }
}

export class CacheUnavailableError extends CacheError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super(details, options, { code: 'CACHE_UNAVAILABLE', httpStatus: 503, message: 'Cache unavailable' });
  }
}

export class CacheTimeoutError extends CacheError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super(details, options, { code: 'CACHE_TIMEOUT', httpStatus: 504, message: 'Cache operation timed out' });
  }
}

export class CacheAuthenticationError extends CacheError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super(details, options, { code: 'CACHE_AUTH_FAILED', httpStatus: 500, message: 'Cache authentication failed' });
  }
}

export class CacheWrongTypeError extends CacheError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super(details, options, {
      code: 'CACHE_WRONG_TYPE',
      httpStatus: 500,
      message: 'Operation against a key holding the wrong kind of value',
    });
  }
}

export class LockNotAcquiredError extends BaseError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super({ code: 'LOCK_NOT_ACQUIRED', httpStatus: 409, message: 'Lock is held by another owner' }, details, options);
  }
}

export class RateLimitExceededError extends BaseError {
  readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number, details?: ErrorDetails, options?: ErrorOptions) {
    super(
      { code: 'RATE_LIMIT_EXCEEDED', httpStatus: 429, message: 'Rate limit exceeded' },
      { retryAfterSeconds, ...details },
      options,
    );
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
