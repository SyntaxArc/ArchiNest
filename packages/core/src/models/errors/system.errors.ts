import { BaseError } from './base.error.js';

export class InternalError extends BaseError {
  static override readonly code: string = 'INTERNAL_ERROR';
  static override readonly httpStatus: number = 500;
  static override readonly grpcStatus: number = 13;
  static override readonly defaultMessage: string = 'Internal system error occurred';
}

export class ConfigurationError extends BaseError {
  static override readonly code: string = 'CONFIGURATION_ERROR';
  static override readonly httpStatus: number = 500;
  static override readonly grpcStatus: number = 13;
  static override readonly defaultMessage: string = 'Error in system configuration';
}

export class UnavailableError extends BaseError {
  static override readonly code: string = 'UNAVAILABLE';
  static override readonly httpStatus: number = 503;
  static override readonly grpcStatus: number = 14;
  static override readonly defaultMessage: string = 'Service is currently unavailable';
}

export class UnknownError extends BaseError {
  static override readonly code: string = 'UNKNOWN_ERROR';
  static override readonly httpStatus: number = 500;
  static override readonly grpcStatus: number = 2;
  static override readonly defaultMessage: string = 'An unknown error occurred';
}

export class AbortedError extends BaseError {
  static override readonly code: string = 'ABORTED';
  static override readonly httpStatus: number = 409;
  static override readonly grpcStatus: number = 10;
  static override readonly defaultMessage: string = 'Operation was aborted';
}

export class DeadlockDetectedError extends BaseError {
  static override readonly code: string = 'DEADLOCK';
  static override readonly httpStatus: number = 500;
  static override readonly grpcStatus: number = 13;
  static override readonly defaultMessage: string = 'Deadlock detected';
}

export class DeadlineExceededError extends BaseError {
  static override readonly code: string = 'DEADLINE_EXCEEDED';
  static override readonly httpStatus: number = 408;
  static override readonly grpcStatus: number = 4;
  static override readonly defaultMessage: string = 'Operation exceeded its deadline';
}

export class DeprecationError extends BaseError {
  static override readonly code: string = 'DEPRECATED_FEATURE';
  static override readonly httpStatus: number = 410;
  static override readonly grpcStatus: number = 14;
  static override readonly defaultMessage: string = 'This feature is deprecated and should no longer be used';
}
