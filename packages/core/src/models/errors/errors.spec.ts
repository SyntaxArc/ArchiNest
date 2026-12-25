import { describe, expect, it } from 'vitest';
import {
  AbortedError,
  AccountDisabledError,
  AccountLockedError,
  AlreadyExistsError,
  BadGatewayError,
  BaseError,
  BusinessRuleViolationError,
  CacheAuthenticationError,
  CacheError,
  CacheMissError,
  CacheTimeoutError,
  CacheUnavailableError,
  CacheWrongTypeError,
  ConfigurationError,
  ConflictError,
  ConnectionTimeoutError,
  DataLossError,
  DatabaseConfigurationError,
  DatabaseConnectionError,
  DatabaseConstraintError,
  DatabaseDeadlockError,
  DatabaseError,
  DatabaseIntegrityError,
  DatabaseQueryError,
  DatabaseResourceExhaustedError,
  DatabaseSerializationError,
  DatabaseTimeoutError,
  DatabaseTransactionError,
  DatabaseUnknownOutcomeError,
  DeadlineExceededError,
  DeadlockDetectedError,
  DeprecationError,
  FailedPreconditionError,
  FileTooLargeError,
  GatewayTimeoutError,
  InsufficientBalanceError,
  InsufficientFundsError,
  InternalError,
  InvalidArgumentError,
  InvalidCredentialsError,
  InvalidDateError,
  InvalidEmailError,
  InvalidEntityTypeError,
  InvalidFileTypeError,
  InvalidFormatError,
  InvalidIpError,
  InvalidJsonError,
  InvalidLandlineNumberError,
  InvalidNationalCodeError,
  InvalidOperationError,
  InvalidPasswordError,
  InvalidPhoneNumberError,
  InvalidStateError,
  InvalidTimestampError,
  InvalidTokenError,
  InvalidUrlError,
  InvalidVerificationCodeError,
  ClientAlreadyExistsError,
  KeycloakConnectionTimeoutError,
  PasswordPolicyError,
  RealmAlreadyExistsError,
  RoleAlreadyExistsError,
  UserAlreadyExistsError,
  KeycloakBadRequestError,
  KeycloakConflictError,
  KeycloakInsufficientPermissionsError,
  KeycloakInternalError,
  KeycloakInvalidCredentialsError,
  KeycloakInvalidTokenError,
  KeycloakMissingTokenError,
  KeycloakRateLimitedError,
  KeycloakResourceExistsError,
  KeycloakResourceNotFoundError,
  KeycloakTokenExpiredError,
  KeycloakUnavailableError,
  MaintenanceModeError,
  NetworkError,
  NotFoundError,
  OutOfRangeError,
  PermissionDeniedError,
  QuotaExceededError,
  RateLimitExceededError,
  ResourceBusyError,
  ResourceExhaustedError,
  ResourceLockedError,
  ServiceUnavailableError,
  SessionExpiredError,
  StorageError,
  TokenExpiredError,
  UnauthenticatedError,
  UnavailableError,
  UnknownError,
} from './index.js';
import type { ErrorDetails, ErrorOptions } from './index.js';
import { fillMessage } from './message-template.js';

type Constructible = new (details?: ErrorDetails, options?: ErrorOptions) => BaseError;
type Row = [Constructible, string, number, abstract new (...args: never[]) => Error];

const taxonomy: Row[] = [
  [UnauthenticatedError, 'UNAUTHENTICATED', 401, BaseError],
  [InvalidCredentialsError, 'INVALID_CREDENTIALS', 401, UnauthenticatedError],
  [TokenExpiredError, 'TOKEN_EXPIRED', 401, UnauthenticatedError],
  [InvalidTokenError, 'INVALID_TOKEN', 401, UnauthenticatedError],
  [SessionExpiredError, 'SESSION_EXPIRED', 401, UnauthenticatedError],
  [PermissionDeniedError, 'PERMISSION_DENIED', 403, BaseError],
  [AccountLockedError, 'ACCOUNT_LOCKED', 403, PermissionDeniedError],
  [AccountDisabledError, 'ACCOUNT_DISABLED', 403, PermissionDeniedError],
  [InvalidVerificationCodeError, 'INVALID_VERIFICATION_CODE', 400, InvalidArgumentError],
  [InvalidStateError, 'INVALID_STATE', 409, BaseError],
  [FailedPreconditionError, 'FAILED_PRECONDITION', 412, BaseError],
  [BusinessRuleViolationError, 'BUSINESS_RULE_VIOLATION', 409, BaseError],
  [InvalidOperationError, 'INVALID_OPERATION', 403, BaseError],
  [InsufficientFundsError, 'INSUFFICIENT_FUNDS', 402, BaseError],
  [InsufficientBalanceError, 'INSUFFICIENT_BALANCE', 402, BaseError],
  [MaintenanceModeError, 'MAINTENANCE_MODE', 503, BaseError],
  [DatabaseError, 'DATABASE_ERROR', 500, BaseError],
  [DatabaseQueryError, 'DATABASE_QUERY_ERROR', 500, DatabaseError],
  [DatabaseConnectionError, 'DATABASE_CONNECTION_ERROR', 503, DatabaseQueryError],
  [DatabaseTransactionError, 'DATABASE_TRANSACTION_ERROR', 500, DatabaseError],
  [DatabaseTimeoutError, 'DATABASE_TIMEOUT_ERROR', 408, DatabaseQueryError],
  [DatabaseConstraintError, 'DATABASE_CONSTRAINT_ERROR', 409, DatabaseQueryError],
  [DatabaseIntegrityError, 'DATABASE_INTEGRITY_ERROR', 409, DatabaseQueryError],
  [DatabaseDeadlockError, 'DATABASE_DEADLOCK_ERROR', 409, DatabaseQueryError],
  [DatabaseSerializationError, 'DATABASE_SERIALIZATION_ERROR', 409, DatabaseQueryError],
  [DatabaseResourceExhaustedError, 'DATABASE_RESOURCE_EXHAUSTED_ERROR', 503, DatabaseQueryError],
  [DatabaseUnknownOutcomeError, 'DATABASE_UNKNOWN_OUTCOME_ERROR', 500, DatabaseQueryError],
  [DatabaseConfigurationError, 'DATABASE_CONFIGURATION_ERROR', 500, DatabaseError],
  [CacheError, 'CACHE_ERROR', 500, BaseError],
  [CacheMissError, 'CACHE_MISS', 404, CacheError],
  [CacheUnavailableError, 'CACHE_UNAVAILABLE', 503, CacheError],
  [CacheTimeoutError, 'CACHE_TIMEOUT', 504, CacheError],
  [CacheAuthenticationError, 'CACHE_AUTH_FAILED', 500, CacheError],
  [CacheWrongTypeError, 'CACHE_WRONG_TYPE', 500, CacheError],
  [NetworkError, 'NETWORK_ERROR', 502, BaseError],
  [ConnectionTimeoutError, 'CONNECTION_TIMEOUT', 408, BaseError],
  [ServiceUnavailableError, 'SERVICE_UNAVAILABLE', 503, BaseError],
  [GatewayTimeoutError, 'GATEWAY_TIMEOUT', 504, BaseError],
  [BadGatewayError, 'BAD_GATEWAY', 502, BaseError],
  [RateLimitExceededError, 'RATE_LIMIT_EXCEEDED', 429, BaseError],
  [NotFoundError, 'NOT_FOUND', 404, BaseError],
  [AlreadyExistsError, 'ALREADY_EXISTS', 409, BaseError],
  [ConflictError, 'CONFLICT', 409, BaseError],
  [ResourceLockedError, 'RESOURCE_LOCKED', 409, BaseError],
  [ResourceBusyError, 'RESOURCE_BUSY', 409, BaseError],
  [DataLossError, 'DATA_LOSS', 500, BaseError],
  [InvalidEntityTypeError, 'INVALID_ENTITY', 400, BaseError],
  [FileTooLargeError, 'FILE_TOO_LARGE', 400, BaseError],
  [InvalidFileTypeError, 'INVALID_FILE_TYPE', 400, BaseError],
  [QuotaExceededError, 'QUOTA_EXCEEDED', 403, BaseError],
  [ResourceExhaustedError, 'RESOURCE_EXHAUSTED', 429, BaseError],
  [StorageError, 'STORAGE_ERROR', 500, BaseError],
  [InternalError, 'INTERNAL_ERROR', 500, BaseError],
  [ConfigurationError, 'CONFIGURATION_ERROR', 500, BaseError],
  [UnavailableError, 'UNAVAILABLE', 503, BaseError],
  [UnknownError, 'UNKNOWN_ERROR', 500, BaseError],
  [AbortedError, 'ABORTED', 409, BaseError],
  [DeadlockDetectedError, 'DEADLOCK', 500, BaseError],
  [DeadlineExceededError, 'DEADLINE_EXCEEDED', 408, BaseError],
  [DeprecationError, 'DEPRECATED_FEATURE', 410, BaseError],
  [InvalidArgumentError, 'INVALID_ARGUMENT', 400, BaseError],
  [InvalidFormatError, 'INVALID_FORMAT', 400, InvalidArgumentError],
  [InvalidEmailError, 'INVALID_EMAIL', 400, InvalidArgumentError],
  [InvalidPhoneNumberError, 'INVALID_PHONE', 400, InvalidArgumentError],
  [InvalidLandlineNumberError, 'INVALID_LANDLINE', 400, InvalidArgumentError],
  [InvalidNationalCodeError, 'INVALID_NATIONAL_CODE', 400, InvalidArgumentError],
  [InvalidDateError, 'INVALID_DATE', 400, InvalidArgumentError],
  [InvalidUrlError, 'INVALID_URL', 400, InvalidArgumentError],
  [InvalidIpError, 'INVALID_IP', 400, InvalidArgumentError],
  [InvalidJsonError, 'INVALID_JSON', 400, InvalidArgumentError],
  [InvalidTimestampError, 'INVALID_TIMESTAMP', 400, InvalidArgumentError],
  [OutOfRangeError, 'OUT_OF_RANGE', 400, InvalidArgumentError],
  [KeycloakInvalidCredentialsError, 'KEYCLOAK_INVALID_CREDENTIALS', 401, UnauthenticatedError],
  [KeycloakInvalidTokenError, 'KEYCLOAK_INVALID_TOKEN', 401, UnauthenticatedError],
  [KeycloakTokenExpiredError, 'KEYCLOAK_TOKEN_EXPIRED', 401, UnauthenticatedError],
  [KeycloakMissingTokenError, 'KEYCLOAK_MISSING_TOKEN', 401, UnauthenticatedError],
  [KeycloakInsufficientPermissionsError, 'KEYCLOAK_INSUFFICIENT_PERMISSIONS', 403, PermissionDeniedError],
  [KeycloakResourceNotFoundError, 'KEYCLOAK_RESOURCE_NOT_FOUND', 404, NotFoundError],
  [KeycloakResourceExistsError, 'KEYCLOAK_RESOURCE_EXISTS', 409, AlreadyExistsError],
  [KeycloakConflictError, 'KEYCLOAK_CONFLICT', 409, ConflictError],
  [KeycloakBadRequestError, 'KEYCLOAK_BAD_REQUEST', 400, InvalidArgumentError],
  [KeycloakRateLimitedError, 'KEYCLOAK_RATE_LIMITED', 429, RateLimitExceededError],
  [KeycloakUnavailableError, 'KEYCLOAK_UNAVAILABLE', 503, UnavailableError],
  [KeycloakInternalError, 'KEYCLOAK_ERROR', 500, InternalError],
  [UserAlreadyExistsError, 'USER_ALREADY_EXISTS', 409, KeycloakResourceExistsError],
  [ClientAlreadyExistsError, 'CLIENT_ALREADY_EXISTS', 409, KeycloakResourceExistsError],
  [RoleAlreadyExistsError, 'ROLE_ALREADY_EXISTS', 409, KeycloakResourceExistsError],
  [RealmAlreadyExistsError, 'REALM_ALREADY_EXISTS', 409, KeycloakResourceExistsError],
  [PasswordPolicyError, 'PASSWORD_POLICY_VIOLATION', 400, KeycloakBadRequestError],
  [KeycloakConnectionTimeoutError, 'KEYCLOAK_CONNECTION_TIMEOUT', 504, KeycloakUnavailableError],
];

describe('error taxonomy', () => {
  it.each(taxonomy)('%o carries its code, status and parent', (ErrorClass, code, status, Parent) => {
    const error = new ErrorClass();

    expect(error).toBeInstanceOf(Parent);
    expect(error).toBeInstanceOf(BaseError);
    expect(error.name).toBe(ErrorClass.name);
    expect(error.code).toBe(code);
    expect(error.httpStatus).toBe(status);
    expect(error.message).not.toBe('');
    expect(error.message).toBe(fillMessage((ErrorClass as unknown as typeof BaseError).defaultMessage));
    expect(error.details).toBeUndefined();
  });

  it.each(taxonomy)('%o accepts a message and code override', (ErrorClass, _code, status) => {
    const error = new ErrorClass({ field: 'email' }, { message: 'Custom', code: 'CUSTOM' });

    expect(error.message).toBe('Custom');
    expect(error.code).toBe('CUSTOM');
    expect(error.httpStatus).toBe(status);
    expect(error.details).toEqual({ field: 'email' });
  });

  it('keeps the original cause', () => {
    const cause = new Error('unique violation');

    expect(new ConflictError(undefined, { cause }).cause).toBe(cause);
  });

  it('lets a domain error declare its own defaults', () => {
    class MemberAlreadyExistsError extends AlreadyExistsError {
      static override readonly code: string = 'USER_ALREADY_EXISTS';
    }

    const error = new MemberAlreadyExistsError({ email: 'a@b.c' });

    expect(error).toBeInstanceOf(AlreadyExistsError);
    expect(error.code).toBe('USER_ALREADY_EXISTS');
    expect(error.httpStatus).toBe(409);
    expect(error.name).toBe('MemberAlreadyExistsError');
  });

  it('reads retryAfterSeconds from the details of a rate limit error', () => {
    expect(new RateLimitExceededError({ retryAfterSeconds: 12, limit: 5 }).retryAfterSeconds).toBe(12);
    expect(new RateLimitExceededError({ retryAfterSeconds: '12' }).retryAfterSeconds).toBeUndefined();
    expect(new RateLimitExceededError().retryAfterSeconds).toBeUndefined();
    expect(new KeycloakRateLimitedError({ retryAfterSeconds: 3 }).retryAfterSeconds).toBe(3);
  });

  it('carries the unmet requirements of an invalid password', () => {
    const error = new InvalidPasswordError(['too short'], { message: 'Weak' });

    expect(error).toBeInstanceOf(InvalidArgumentError);
    expect(error.code).toBe('INVALID_PASSWORD');
    expect(error.httpStatus).toBe(400);
    expect(error.message).toBe('Weak');
    expect(error.details).toEqual({ requirements: ['too short'] });
  });
});

describe('ConfigurationError', () => {
  it('names the reason or the issues in its message', () => {
    expect(new ConfigurationError({ reason: 'VAULT.ADDR is required' }).message).toBe('Error in system configuration: VAULT.ADDR is required');
    expect(new ConfigurationError({ issues: ['a', 'b'], reason: 'c' }).message).toBe('Error in system configuration: a; b');
    expect(new ConfigurationError().message).toBe('Error in system configuration');
    expect(new ConfigurationError({ reason: 'c' }, { message: 'own' }).message).toBe('own');
  });
});
