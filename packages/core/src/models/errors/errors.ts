import { BaseError } from './base.error.js';
import type { ErrorDetails, ErrorOptions } from './base.error.js';

export class NotFoundError extends BaseError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super({ code: 'NOT_FOUND', httpStatus: 404, message: 'Resource not found' }, details, options);
  }
}

export class AlreadyExistsError extends BaseError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super({ code: 'ALREADY_EXISTS', httpStatus: 409, message: 'Resource already exists' }, details, options);
  }
}

export class InvalidArgumentError extends BaseError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super({ code: 'INVALID_ARGUMENT', httpStatus: 400, message: 'Invalid argument' }, details, options);
  }
}

export class BusinessRuleViolationError extends BaseError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super({ code: 'BUSINESS_RULE_VIOLATION', httpStatus: 422, message: 'Business rule violated' }, details, options);
  }
}

export class ConflictError extends BaseError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super({ code: 'CONFLICT', httpStatus: 409, message: 'Conflict with current state' }, details, options);
  }
}

export class UnauthenticatedError extends BaseError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super({ code: 'UNAUTHENTICATED', httpStatus: 401, message: 'Authentication required' }, details, options);
  }
}

export class PermissionDeniedError extends BaseError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super({ code: 'PERMISSION_DENIED', httpStatus: 403, message: 'Permission denied' }, details, options);
  }
}

export class InternalError extends BaseError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super({ code: 'INTERNAL', httpStatus: 500, message: 'Internal error' }, details, options);
  }
}

export class RateLimitedError extends BaseError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super({ code: 'RATE_LIMITED', httpStatus: 429, message: 'Too many requests' }, details, options);
  }
}

export class UnavailableError extends BaseError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super({ code: 'UNAVAILABLE', httpStatus: 503, message: 'Service unavailable' }, details, options);
  }
}
