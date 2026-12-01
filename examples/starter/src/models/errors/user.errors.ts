import { AlreadyExistsError, NotFoundError } from '@archinest/core';
import type { ErrorDetails, ErrorOptions } from '@archinest/core';

export class UserAlreadyExistsError extends AlreadyExistsError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super(details, { code: 'USER_ALREADY_EXISTS', message: 'User already exists', ...options });
  }
}

export class UserNotFoundError extends NotFoundError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super(details, { code: 'USER_NOT_FOUND', message: 'User not found', ...options });
  }
}
