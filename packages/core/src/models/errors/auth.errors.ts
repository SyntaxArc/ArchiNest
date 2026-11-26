import type { ErrorDetails, ErrorOptions } from './base.error.js';
import { InvalidArgumentError, UnauthenticatedError } from './errors.js';

export class InvalidTokenError extends UnauthenticatedError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super(details, { code: 'INVALID_TOKEN', message: 'Invalid token', ...options });
  }
}

export class TokenExpiredError extends UnauthenticatedError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super(details, { code: 'TOKEN_EXPIRED', message: 'Token expired', ...options });
  }
}

export class InvalidPasswordError extends InvalidArgumentError {
  constructor(requirements: readonly string[], options?: ErrorOptions) {
    super({ requirements }, { code: 'INVALID_PASSWORD', message: 'Password does not meet the policy', ...options });
  }
}
