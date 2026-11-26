import { BaseError } from './base.error.js';
import { InvalidArgumentError } from './validation.errors.js';

export class UnauthenticatedError extends BaseError {
  static override readonly code: string = 'UNAUTHENTICATED';
  static override readonly httpStatus: number = 401;
  static override readonly defaultMessage: string = 'You are not authorized to perform this action';
}

export class InvalidCredentialsError extends UnauthenticatedError {
  static override readonly code: string = 'INVALID_CREDENTIALS';
  static override readonly httpStatus: number = 401;
  static override readonly defaultMessage: string = 'Invalid username or password';
}

export class TokenExpiredError extends UnauthenticatedError {
  static override readonly code: string = 'TOKEN_EXPIRED';
  static override readonly httpStatus: number = 401;
  static override readonly defaultMessage: string = 'Authentication token has expired';
}

export class InvalidTokenError extends UnauthenticatedError {
  static override readonly code: string = 'INVALID_TOKEN';
  static override readonly httpStatus: number = 401;
  static override readonly defaultMessage: string = 'Invalid authentication token';
}

export class SessionExpiredError extends UnauthenticatedError {
  static override readonly code: string = 'SESSION_EXPIRED';
  static override readonly httpStatus: number = 401;
  static override readonly defaultMessage: string = 'Session has expired';
}

export class PermissionDeniedError extends BaseError {
  static override readonly code: string = 'PERMISSION_DENIED';
  static override readonly httpStatus: number = 403;
  static override readonly defaultMessage: string = 'Permission denied for this operation';
}

export class AccountLockedError extends PermissionDeniedError {
  static override readonly code: string = 'ACCOUNT_LOCKED';
  static override readonly httpStatus: number = 403;
  static override readonly defaultMessage: string = 'Account has been locked due to too many failed attempts';
}

export class AccountDisabledError extends PermissionDeniedError {
  static override readonly code: string = 'ACCOUNT_DISABLED';
  static override readonly httpStatus: number = 403;
  static override readonly defaultMessage: string = 'Account has been disabled';
}

export class InvalidVerificationCodeError extends InvalidArgumentError {
  static override readonly code: string = 'INVALID_VERIFICATION_CODE';
  static override readonly httpStatus: number = 400;
  static override readonly defaultMessage: string = 'Invalid verification code';
}
