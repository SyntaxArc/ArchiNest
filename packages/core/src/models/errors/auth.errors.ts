import { BaseError } from './base.error.js';
import { InvalidArgumentError } from './validation.errors.js';

export class UnauthenticatedError extends BaseError {
  static override readonly code: string = 'UNAUTHENTICATED';
  static override readonly httpStatus: number = 401;
  static override readonly grpcStatus: number = 16;
  static override readonly messageEn: string = 'You are not authorized to perform this action';
  static override readonly messageFa: string = 'شما مجوز انجام این عمل را ندارید.';
}

export class InvalidCredentialsError extends UnauthenticatedError {
  static override readonly code: string = 'INVALID_CREDENTIALS';
  static override readonly messageEn: string = 'Invalid username or password: {username}';
  static override readonly messageFa: string = 'نام کاربری یا رمز عبور نامعتبر است: {username}';
}

export class TokenExpiredError extends UnauthenticatedError {
  static override readonly code: string = 'TOKEN_EXPIRED';
  static override readonly messageEn: string = 'Authentication token has expired';
  static override readonly messageFa: string = 'توکن احراز هویت منقضی شده است.';
}

export class InvalidTokenError extends UnauthenticatedError {
  static override readonly code: string = 'INVALID_TOKEN';
  static override readonly messageEn: string = 'Invalid authentication token';
  static override readonly messageFa: string = 'توکن احراز هویت نامعتبر است.';
}

export class SessionExpiredError extends UnauthenticatedError {
  static override readonly code: string = 'SESSION_EXPIRED';
  static override readonly messageEn: string = 'Session has expired: {sessionId}';
  static override readonly messageFa: string = 'نشست کاربری منقضی شده است: {sessionId}';
}

export class PermissionDeniedError extends BaseError {
  static override readonly code: string = 'PERMISSION_DENIED';
  static override readonly httpStatus: number = 403;
  static override readonly grpcStatus: number = 7;
  static override readonly messageEn: string = 'Permission denied for this operation';
  static override readonly messageFa: string = 'دسترسی برای انجام این عملیات وجود ندارد.';
}

export class AccountLockedError extends PermissionDeniedError {
  static override readonly code: string = 'ACCOUNT_LOCKED';
  static override readonly messageEn: string = 'Account has been locked due to too many failed attempts';
  static override readonly messageFa: string = 'حساب کاربری به دلیل تلاش‌های ناموفق متعدد قفل شده است';
}

export class AccountDisabledError extends PermissionDeniedError {
  static override readonly code: string = 'ACCOUNT_DISABLED';
  static override readonly messageEn: string = 'Account has been disabled';
  static override readonly messageFa: string = 'حساب کاربری غیرفعال شده است';
}

export class InvalidVerificationCodeError extends InvalidArgumentError {
  static override readonly code: string = 'INVALID_VERIFICATION_CODE';
  static override readonly messageEn: string = 'Invalid verification code';
  static override readonly messageFa: string = 'کد تایید نامعتبر است';
}
