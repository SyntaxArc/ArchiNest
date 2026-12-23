import { BaseError } from './base.error.js';
import type { ErrorDetails, ErrorOptions } from './base.error.js';

export class NetworkError extends BaseError {
  static override readonly code: string = 'NETWORK_ERROR';
  static override readonly httpStatus: number = 502;
  static override readonly grpcStatus: number = 14;
  static override readonly defaultMessage: string = 'Network error occurred';
}

export class ConnectionTimeoutError extends BaseError {
  static override readonly code: string = 'CONNECTION_TIMEOUT';
  static override readonly httpStatus: number = 408;
  static override readonly grpcStatus: number = 4;
  static override readonly defaultMessage: string = 'Connection timed out';
}

export class ServiceUnavailableError extends BaseError {
  static override readonly code: string = 'SERVICE_UNAVAILABLE';
  static override readonly httpStatus: number = 503;
  static override readonly grpcStatus: number = 14;
  static override readonly defaultMessage: string = 'Service is currently unavailable';
}

export class GatewayTimeoutError extends BaseError {
  static override readonly code: string = 'GATEWAY_TIMEOUT';
  static override readonly httpStatus: number = 504;
  static override readonly grpcStatus: number = 4;
  static override readonly defaultMessage: string = 'Gateway timeout';
}

export class BadGatewayError extends BaseError {
  static override readonly code: string = 'BAD_GATEWAY';
  static override readonly httpStatus: number = 502;
  static override readonly grpcStatus: number = 14;
  static override readonly defaultMessage: string = 'Bad gateway';
}

export class RateLimitExceededError extends BaseError {
  static override readonly code: string = 'RATE_LIMIT_EXCEEDED';
  static override readonly httpStatus: number = 429;
  static override readonly grpcStatus: number = 8;
  static override readonly defaultMessage: string = 'Rate limit has been exceeded';
  readonly retryAfterSeconds: number | undefined;

  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super(details, options);
    const retryAfter = details?.['retryAfterSeconds'];
    this.retryAfterSeconds = typeof retryAfter === 'number' ? retryAfter : undefined;
  }
}
