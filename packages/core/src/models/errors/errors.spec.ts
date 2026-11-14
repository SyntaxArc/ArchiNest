import { describe, expect, it } from 'vitest';
import {
  AlreadyExistsError,
  BaseError,
  BusinessRuleViolationError,
  ConflictError,
  InternalError,
  InvalidArgumentError,
  NotFoundError,
  PermissionDeniedError,
  RateLimitedError,
  UnavailableError,
  UnauthenticatedError,
} from './index.js';

describe('error taxonomy', () => {
  it.each([
    [NotFoundError, 'NOT_FOUND', 404],
    [AlreadyExistsError, 'ALREADY_EXISTS', 409],
    [InvalidArgumentError, 'INVALID_ARGUMENT', 400],
    [BusinessRuleViolationError, 'BUSINESS_RULE_VIOLATION', 422],
    [ConflictError, 'CONFLICT', 409],
    [UnauthenticatedError, 'UNAUTHENTICATED', 401],
    [PermissionDeniedError, 'PERMISSION_DENIED', 403],
    [InternalError, 'INTERNAL', 500],
    [RateLimitedError, 'RATE_LIMITED', 429],
    [UnavailableError, 'UNAVAILABLE', 503],
  ])('%o carries a stable code and status', (ErrorClass, code, status) => {
    const error = new ErrorClass();

    expect(error).toBeInstanceOf(BaseError);
    expect(error).toBeInstanceOf(Error);
    expect(error.code).toBe(code);
    expect(error.httpStatus).toBe(status);
    expect(error.details).toBeUndefined();
  });

  it('keeps details, custom message and the original cause', () => {
    const cause = new Error('unique violation');

    const error = new ConflictError({ field: 'email' }, { message: 'Email taken', cause });

    expect(error.message).toBe('Email taken');
    expect(error.details).toEqual({ field: 'email' });
    expect(error.cause).toBe(cause);
  });

  it('lets a domain error inherit the mapping and override the code', () => {
    class UserAlreadyExistsError extends AlreadyExistsError {
      constructor(details?: Record<string, unknown>) {
        super(details, { code: 'USER_ALREADY_EXISTS' });
      }
    }

    const error = new UserAlreadyExistsError({ email: 'a@b.c' });

    expect(error).toBeInstanceOf(AlreadyExistsError);
    expect(error.code).toBe('USER_ALREADY_EXISTS');
    expect(error.httpStatus).toBe(409);
    expect(error.name).toBe('UserAlreadyExistsError');
  });
});
