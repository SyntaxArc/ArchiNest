import { PermissionDeniedError, UnauthenticatedError } from './auth.errors.js';
import { RateLimitExceededError } from './network.errors.js';
import { AlreadyExistsError, ConflictError, NotFoundError } from './resource.errors.js';
import { InternalError, UnavailableError } from './system.errors.js';
import { InvalidArgumentError } from './validation.errors.js';

export class KeycloakInvalidCredentialsError extends UnauthenticatedError {
  static override readonly code: string = 'KEYCLOAK_INVALID_CREDENTIALS';
  static override readonly messageEn: string = 'Invalid credentials';
  static override readonly messageFa: string = 'اطلاعات ورود نامعتبر';
}

export class KeycloakInvalidTokenError extends UnauthenticatedError {
  static override readonly code: string = 'KEYCLOAK_INVALID_TOKEN';
  static override readonly messageEn: string = 'Invalid token';
  static override readonly messageFa: string = 'توکن نامعتبر است';
}

export class KeycloakTokenExpiredError extends UnauthenticatedError {
  static override readonly code: string = 'KEYCLOAK_TOKEN_EXPIRED';
  static override readonly messageEn: string = 'Token expired';
  static override readonly messageFa: string = 'توکن منقضی شده است';
}

export class KeycloakMissingTokenError extends UnauthenticatedError {
  static override readonly code: string = 'KEYCLOAK_MISSING_TOKEN';
  static override readonly messageEn: string = 'Bearer token required';
  static override readonly messageFa: string = 'توکن Bearer الزامی است';
}

export class KeycloakInsufficientPermissionsError extends PermissionDeniedError {
  static override readonly code: string = 'KEYCLOAK_INSUFFICIENT_PERMISSIONS';
  static override readonly messageEn: string = 'Insufficient permissions';
  static override readonly messageFa: string = 'دسترسی کافی نیست';
}

export class KeycloakResourceNotFoundError extends NotFoundError {
  static override readonly code: string = 'KEYCLOAK_RESOURCE_NOT_FOUND';
  static override readonly messageEn: string = 'Resource not found';
  static override readonly messageFa: string = 'منبع یافت نشد';
}

export class KeycloakResourceExistsError extends AlreadyExistsError {
  static override readonly code: string = 'KEYCLOAK_RESOURCE_EXISTS';
  static override readonly messageEn: string = 'Resource already exists';
  static override readonly messageFa: string = 'منبع از قبل وجود دارد';
}

export class UserAlreadyExistsError extends KeycloakResourceExistsError {
  static override readonly code: string = 'USER_ALREADY_EXISTS';
  static override readonly messageEn: string = 'User already exists';
  static override readonly messageFa: string = 'کاربر از قبل وجود دارد';
}

export class ClientAlreadyExistsError extends KeycloakResourceExistsError {
  static override readonly code: string = 'CLIENT_ALREADY_EXISTS';
  static override readonly messageEn: string = 'Client already exists';
  static override readonly messageFa: string = 'کلاینت از قبل وجود دارد';
}

export class RoleAlreadyExistsError extends KeycloakResourceExistsError {
  static override readonly code: string = 'ROLE_ALREADY_EXISTS';
  static override readonly messageEn: string = 'Role already exists';
  static override readonly messageFa: string = 'نقش از قبل وجود دارد';
}

export class RealmAlreadyExistsError extends KeycloakResourceExistsError {
  static override readonly code: string = 'REALM_ALREADY_EXISTS';
  static override readonly messageEn: string = 'Realm already exists';
  static override readonly messageFa: string = 'قلمرو از قبل وجود دارد';
}

export class KeycloakConflictError extends ConflictError {
  static override readonly code: string = 'KEYCLOAK_CONFLICT';
  static override readonly messageEn: string = 'Conflict with current state';
  static override readonly messageFa: string = 'تعارض با وضعیت فعلی';
}

export class KeycloakBadRequestError extends InvalidArgumentError {
  static override readonly code: string = 'KEYCLOAK_BAD_REQUEST';
  static override readonly messageEn: string = 'Invalid argument';
  static override readonly messageFa: string = 'پارامتر ورودی نامعتبر است';
}

export class PasswordPolicyError extends KeycloakBadRequestError {
  static override readonly code: string = 'PASSWORD_POLICY_VIOLATION';
  static override readonly messageEn: string = 'Password does not meet policy requirements';
  static override readonly messageFa: string = 'رمز عبور الزامات سیاست را برآورده نمی‌کند';
}

export class KeycloakRateLimitedError extends RateLimitExceededError {
  static override readonly code: string = 'KEYCLOAK_RATE_LIMITED';
  static override readonly messageEn: string = 'Keycloak rate limit exceeded';
  static override readonly messageFa: string = 'تعداد درخواست‌ها به Keycloak از حد مجاز گذشته است';
}

export class KeycloakUnavailableError extends UnavailableError {
  static override readonly code: string = 'KEYCLOAK_UNAVAILABLE';
  static override readonly messageEn: string = 'Keycloak is unavailable';
  static override readonly messageFa: string = 'سرویس در دسترس نیست';
}

export class KeycloakConnectionTimeoutError extends KeycloakUnavailableError {
  static override readonly code: string = 'KEYCLOAK_CONNECTION_TIMEOUT';
  static override readonly httpStatus: number = 504;
  static override readonly grpcStatus: number = 4;
  static override readonly messageEn: string = 'Keycloak connection timed out';
  static override readonly messageFa: string = 'زمان اتصال به پایان رسید';
}

export class KeycloakInternalError extends InternalError {
  static override readonly code: string = 'KEYCLOAK_ERROR';
  static override readonly messageEn: string = 'Keycloak request failed';
  static override readonly messageFa: string = 'درخواست به Keycloak ناموفق بود';
}
