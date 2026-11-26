import { PermissionDeniedError, UnauthenticatedError } from './auth.errors.js';
import { RateLimitExceededError } from './network.errors.js';
import { AlreadyExistsError, ConflictError, NotFoundError } from './resource.errors.js';
import { InternalError, UnavailableError } from './system.errors.js';
import { InvalidArgumentError } from './validation.errors.js';

export class KeycloakInvalidCredentialsError extends UnauthenticatedError {
  static override readonly code: string = 'KEYCLOAK_INVALID_CREDENTIALS';
  static override readonly defaultMessage: string = 'Invalid credentials';
}

export class KeycloakInvalidTokenError extends UnauthenticatedError {
  static override readonly code: string = 'KEYCLOAK_INVALID_TOKEN';
  static override readonly defaultMessage: string = 'Invalid token';
}

export class KeycloakTokenExpiredError extends UnauthenticatedError {
  static override readonly code: string = 'KEYCLOAK_TOKEN_EXPIRED';
  static override readonly defaultMessage: string = 'Token expired';
}

export class KeycloakMissingTokenError extends UnauthenticatedError {
  static override readonly code: string = 'KEYCLOAK_MISSING_TOKEN';
  static override readonly defaultMessage: string = 'Bearer token required';
}

export class KeycloakInsufficientPermissionsError extends PermissionDeniedError {
  static override readonly code: string = 'KEYCLOAK_INSUFFICIENT_PERMISSIONS';
  static override readonly defaultMessage: string = 'Insufficient permissions';
}

export class KeycloakResourceNotFoundError extends NotFoundError {
  static override readonly code: string = 'KEYCLOAK_RESOURCE_NOT_FOUND';
  static override readonly defaultMessage: string = 'Resource not found';
}

export class KeycloakResourceExistsError extends AlreadyExistsError {
  static override readonly code: string = 'KEYCLOAK_RESOURCE_EXISTS';
  static override readonly defaultMessage: string = 'Resource already exists';
}

export class KeycloakConflictError extends ConflictError {
  static override readonly code: string = 'KEYCLOAK_CONFLICT';
  static override readonly defaultMessage: string = 'Conflict with current state';
}

export class KeycloakBadRequestError extends InvalidArgumentError {
  static override readonly code: string = 'KEYCLOAK_BAD_REQUEST';
  static override readonly defaultMessage: string = 'Invalid argument';
}

export class KeycloakRateLimitedError extends RateLimitExceededError {
  static override readonly code: string = 'KEYCLOAK_RATE_LIMITED';
  static override readonly defaultMessage: string = 'Keycloak rate limit exceeded';
}

export class KeycloakUnavailableError extends UnavailableError {
  static override readonly code: string = 'KEYCLOAK_UNAVAILABLE';
  static override readonly defaultMessage: string = 'Keycloak is unavailable';
}

export class KeycloakInternalError extends InternalError {
  static override readonly code: string = 'KEYCLOAK_ERROR';
  static override readonly defaultMessage: string = 'Keycloak request failed';
}
