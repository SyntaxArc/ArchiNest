export { BaseError } from './base.error.js';
export type { ErrorDetails, ErrorOptions } from './base.error.js';
export {
  AlreadyExistsError,
  BusinessRuleViolationError,
  ConflictError,
  InternalError,
  InvalidArgumentError,
  NotFoundError,
  PermissionDeniedError,
  RateLimitedError,
  UnavailableError,
  UnauthenticatedError,
} from './errors.js';
export { InvalidPasswordError, InvalidTokenError, TokenExpiredError } from './auth.errors.js';
export {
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
} from './keycloak.errors.js';
