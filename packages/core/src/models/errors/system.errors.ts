import { BaseError } from './base.error.js';
import type { ErrorDetails, ErrorOptions } from './base.error.js';

export class InternalError extends BaseError {
  static override readonly code: string = 'INTERNAL_ERROR';
  static override readonly httpStatus: number = 500;
  static override readonly grpcStatus: number = 13;
  static override readonly messageEn: string = 'Internal system error occurred';
  static override readonly messageFa: string = 'خطای داخلی سیستم رخ داده است.';
}

function withCause(details: ErrorDetails | undefined): string | undefined {
  const issues: unknown = details?.['issues'];
  const reason: unknown = details?.['reason'];
  const cause = Array.isArray(issues) && issues.length > 0 ? issues.join('; ') : reason;
  return typeof cause === 'string' && cause !== '' ? `${ConfigurationError.messageEn}: ${cause}` : undefined;
}

export class ConfigurationError extends BaseError {
  static override readonly code: string = 'CONFIGURATION_ERROR';
  static override readonly httpStatus: number = 500;
  static override readonly grpcStatus: number = 13;
  static override readonly messageEn: string = 'Error in system configuration';
  static override readonly messageFa: string = 'خطا در پیکربندی سیستم';

  constructor(details?: ErrorDetails, options: ErrorOptions = {}) {
    super(details, { ...options, message: options.message ?? withCause(details) });
  }
}

export class UnavailableError extends BaseError {
  static override readonly code: string = 'UNAVAILABLE';
  static override readonly httpStatus: number = 503;
  static override readonly grpcStatus: number = 14;
  static override readonly messageEn: string = 'Service is currently unavailable';
  static override readonly messageFa: string = 'سرویس در حال حاضر در دسترس نیست.';
}

export class UnknownError extends BaseError {
  static override readonly code: string = 'UNKNOWN_ERROR';
  static override readonly httpStatus: number = 500;
  static override readonly grpcStatus: number = 2;
  static override readonly messageEn: string = 'An unknown error occurred';
  static override readonly messageFa: string = 'خطای ناشناخته‌ای رخ داده است.';
}

export class AbortedError extends BaseError {
  static override readonly code: string = 'ABORTED';
  static override readonly httpStatus: number = 409;
  static override readonly grpcStatus: number = 10;
  static override readonly messageEn: string = 'Operation was aborted';
  static override readonly messageFa: string = 'عملیات متوقف شد.';
}

export class DeadlockDetectedError extends BaseError {
  static override readonly code: string = 'DEADLOCK';
  static override readonly httpStatus: number = 500;
  static override readonly grpcStatus: number = 13;
  static override readonly messageEn: string = 'Deadlock detected';
  static override readonly messageFa: string = 'خطای قفل‌شدگی (Deadlock) تشخیص داده شد.';
}

export class DeadlineExceededError extends BaseError {
  static override readonly code: string = 'DEADLINE_EXCEEDED';
  static override readonly httpStatus: number = 408;
  static override readonly grpcStatus: number = 4;
  static override readonly messageEn: string = 'Operation exceeded its deadline';
  static override readonly messageFa: string = 'عملیات از مهلت زمانی مجاز تجاوز کرد';
}

export class DeprecationError extends BaseError {
  static override readonly code: string = 'DEPRECATED_FEATURE';
  static override readonly httpStatus: number = 410;
  static override readonly grpcStatus: number = 14;
  static override readonly messageEn: string = 'This feature is deprecated and should no longer be used';
  static override readonly messageFa: string = 'این ویژگی منسوخ شده و دیگر نباید استفاده شود';
}
