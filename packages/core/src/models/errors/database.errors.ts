import { BaseError } from './base.error.js';

export class DatabaseError extends BaseError {
  static override readonly code: string = 'DATABASE_ERROR';
  static override readonly httpStatus: number = 500;
  static override readonly grpcStatus: number = 13;
  static override readonly defaultMessage: string = 'Database error occurred';
}

export class DatabaseQueryError extends DatabaseError {
  static override readonly code: string = 'DATABASE_QUERY_ERROR';
  static override readonly defaultMessage: string = 'Error executing database query';
}

export class DatabaseConnectionError extends DatabaseQueryError {
  static override readonly code: string = 'DATABASE_CONNECTION_ERROR';
  static override readonly httpStatus: number = 503;
  static override readonly grpcStatus: number = 14;
  static override readonly defaultMessage: string = 'Failed to connect to the database';
}

export class DatabaseTransactionError extends DatabaseError {
  static override readonly code: string = 'DATABASE_TRANSACTION_ERROR';
  static override readonly defaultMessage: string = 'Error in database transaction';
}

export class DatabaseTimeoutError extends DatabaseQueryError {
  static override readonly code: string = 'DATABASE_TIMEOUT_ERROR';
  static override readonly httpStatus: number = 408;
  static override readonly grpcStatus: number = 4;
  static override readonly defaultMessage: string = 'Database operation timed out';
}

export class DatabaseConstraintError extends DatabaseQueryError {
  static override readonly code: string = 'DATABASE_CONSTRAINT_ERROR';
  static override readonly httpStatus: number = 409;
  static override readonly grpcStatus: number = 9;
  static override readonly defaultMessage: string = 'Database constraint violation';
}

export class DatabaseIntegrityError extends DatabaseQueryError {
  static override readonly code: string = 'DATABASE_INTEGRITY_ERROR';
  static override readonly httpStatus: number = 409;
  static override readonly grpcStatus: number = 9;
  static override readonly defaultMessage: string = 'Database integrity violation';
}

export class DatabaseDeadlockError extends DatabaseQueryError {
  static override readonly code: string = 'DATABASE_DEADLOCK_ERROR';
  static override readonly retryable: boolean = true;
  static override readonly httpStatus: number = 409;
  static override readonly grpcStatus: number = 10;
  static override readonly defaultMessage: string = 'Database deadlock detected';
}

export class DatabaseSerializationError extends DatabaseQueryError {
  static override readonly code: string = 'DATABASE_SERIALIZATION_ERROR';
  static override readonly retryable: boolean = true;
  static override readonly httpStatus: number = 409;
  static override readonly grpcStatus: number = 10;
  static override readonly defaultMessage: string = 'Database serialization failure';
}

export class DatabaseResourceExhaustedError extends DatabaseQueryError {
  static override readonly code: string = 'DATABASE_RESOURCE_EXHAUSTED_ERROR';
  static override readonly retryable: boolean = true;
  static override readonly httpStatus: number = 503;
  static override readonly grpcStatus: number = 8;
  static override readonly defaultMessage: string = 'Database resources exhausted';
}

export class DatabaseUnknownOutcomeError extends DatabaseQueryError {
  static override readonly code: string = 'DATABASE_UNKNOWN_OUTCOME_ERROR';
  static override readonly defaultMessage: string = 'Database statement outcome is unknown';
}

export class DatabaseConfigurationError extends DatabaseError {
  static override readonly code: string = 'DATABASE_CONFIGURATION_ERROR';
  static override readonly defaultMessage: string = 'Database configuration error';
}

export class CacheError extends BaseError {
  static override readonly code: string = 'CACHE_ERROR';
  static override readonly httpStatus: number = 500;
  static override readonly grpcStatus: number = 13;
  static override readonly defaultMessage: string = 'Error accessing cache';
}

export class CacheMissError extends CacheError {
  static override readonly code: string = 'CACHE_MISS';
  static override readonly httpStatus: number = 404;
  static override readonly grpcStatus: number = 5;
  static override readonly defaultMessage: string = 'Requested data not found in cache: {cacheKey}';
}

export class CacheUnavailableError extends CacheError {
  static override readonly code: string = 'CACHE_UNAVAILABLE';
  static override readonly httpStatus: number = 503;
  static override readonly grpcStatus: number = 14;
  static override readonly defaultMessage: string = 'Cache unavailable';
}

export class CacheTimeoutError extends CacheError {
  static override readonly code: string = 'CACHE_TIMEOUT';
  static override readonly httpStatus: number = 504;
  static override readonly grpcStatus: number = 4;
  static override readonly defaultMessage: string = 'Cache operation timed out';
}

export class CacheAuthenticationError extends CacheError {
  static override readonly code: string = 'CACHE_AUTH_FAILED';
  static override readonly defaultMessage: string = 'Cache authentication failed';
}

export class CacheWrongTypeError extends CacheError {
  static override readonly code: string = 'CACHE_WRONG_TYPE';
  static override readonly defaultMessage: string = 'Operation against a key holding the wrong kind of value';
}
