import type { ErrorDetails, ErrorOptions } from './base.error.js';
import {
  AlreadyExistsError,
  ConflictError,
  InternalError,
  InvalidArgumentError,
  NotFoundError,
  PermissionDeniedError,
  RateLimitedError,
  UnauthenticatedError,
  UnavailableError,
} from './errors.js';

export class KeycloakInvalidCredentialsError extends UnauthenticatedError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super(details, { code: 'KEYCLOAK_INVALID_CREDENTIALS', message: 'Invalid credentials', ...options });
  }
}

export class KeycloakInvalidTokenError extends UnauthenticatedError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super(details, { code: 'KEYCLOAK_INVALID_TOKEN', message: 'Invalid token', ...options });
  }
}

export class KeycloakTokenExpiredError extends UnauthenticatedError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super(details, { code: 'KEYCLOAK_TOKEN_EXPIRED', message: 'Token expired', ...options });
  }
}

export class KeycloakMissingTokenError extends UnauthenticatedError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super(details, { code: 'KEYCLOAK_MISSING_TOKEN', message: 'Bearer token required', ...options });
  }
}

export class KeycloakInsufficientPermissionsError extends PermissionDeniedError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super(details, { code: 'KEYCLOAK_INSUFFICIENT_PERMISSIONS', message: 'Insufficient permissions', ...options });
  }
}

export class KeycloakResourceNotFoundError extends NotFoundError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super(details, { code: 'KEYCLOAK_RESOURCE_NOT_FOUND', ...options });
  }
}

export class KeycloakResourceExistsError extends AlreadyExistsError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super(details, { code: 'KEYCLOAK_RESOURCE_EXISTS', ...options });
  }
}

export class KeycloakConflictError extends ConflictError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super(details, { code: 'KEYCLOAK_CONFLICT', ...options });
  }
}

export class KeycloakBadRequestError extends InvalidArgumentError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super(details, { code: 'KEYCLOAK_BAD_REQUEST', ...options });
  }
}

export class KeycloakRateLimitedError extends RateLimitedError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super(details, { code: 'KEYCLOAK_RATE_LIMITED', message: 'Keycloak rate limit exceeded', ...options });
  }
}

export class KeycloakUnavailableError extends UnavailableError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super(details, { code: 'KEYCLOAK_UNAVAILABLE', message: 'Keycloak is unavailable', ...options });
  }
}

export class KeycloakInternalError extends InternalError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super(details, { code: 'KEYCLOAK_ERROR', message: 'Keycloak request failed', ...options });
  }
}
