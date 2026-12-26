import { BaseError } from './base.error.js';

export class DatabaseError extends BaseError {
  static override readonly code: string = 'DATABASE_ERROR';
  static override readonly httpStatus: number = 500;
  static override readonly grpcStatus: number = 13;
  static override readonly messageEn: string = 'Database error occurred';
  static override readonly messageFa: string = 'خطای پایگاه داده رخ داده است';
}

export class DatabaseQueryError extends DatabaseError {
  static override readonly code: string = 'DATABASE_QUERY_ERROR';
  static override readonly messageEn: string = 'Error executing database query';
  static override readonly messageFa: string = 'خطا در اجرای پرس و جوی پایگاه داده';
}

export class DatabaseConnectionError extends DatabaseQueryError {
  static override readonly code: string = 'DATABASE_CONNECTION_ERROR';
  static override readonly httpStatus: number = 503;
  static override readonly grpcStatus: number = 14;
  static override readonly messageEn: string = 'Failed to connect to the database';
  static override readonly messageFa: string = 'خطا در اتصال به پایگاه داده';
}

export class DatabaseTransactionError extends DatabaseError {
  static override readonly code: string = 'DATABASE_TRANSACTION_ERROR';
  static override readonly messageEn: string = 'Error in database transaction';
  static override readonly messageFa: string = 'خطا در تراکنش پایگاه داده';
}

export class DatabaseTimeoutError extends DatabaseQueryError {
  static override readonly code: string = 'DATABASE_TIMEOUT_ERROR';
  static override readonly httpStatus: number = 408;
  static override readonly grpcStatus: number = 4;
  static override readonly messageEn: string = 'Database operation timed out';
  static override readonly messageFa: string = 'عملیات پایگاه داده با تایم‌اوت مواجه شد';
}

export class DatabaseConstraintError extends DatabaseQueryError {
  static override readonly code: string = 'DATABASE_CONSTRAINT_ERROR';
  static override readonly httpStatus: number = 409;
  static override readonly grpcStatus: number = 9;
  static override readonly messageEn: string = 'Database constraint violation';
  static override readonly messageFa: string = 'نقض محدودیت پایگاه داده';
}

export class DatabaseIntegrityError extends DatabaseQueryError {
  static override readonly code: string = 'DATABASE_INTEGRITY_ERROR';
  static override readonly httpStatus: number = 409;
  static override readonly grpcStatus: number = 9;
  static override readonly messageEn: string = 'Database integrity violation';
  static override readonly messageFa: string = 'نقض یکپارچگی پایگاه داده';
}

export class DatabaseDeadlockError extends DatabaseQueryError {
  static override readonly code: string = 'DATABASE_DEADLOCK_ERROR';
  static override readonly retryable: boolean = true;
  static override readonly httpStatus: number = 409;
  static override readonly grpcStatus: number = 10;
  static override readonly messageEn: string = 'Database deadlock detected';
  static override readonly messageFa: string = 'قفل‌شدگی پایگاه داده تشخیص داده شد';
}

export class DatabaseSerializationError extends DatabaseQueryError {
  static override readonly code: string = 'DATABASE_SERIALIZATION_ERROR';
  static override readonly retryable: boolean = true;
  static override readonly httpStatus: number = 409;
  static override readonly grpcStatus: number = 10;
  static override readonly messageEn: string = 'Database serialization failure';
  static override readonly messageFa: string = 'خطای سریال‌سازی پایگاه داده';
}

export class DatabaseResourceExhaustedError extends DatabaseQueryError {
  static override readonly code: string = 'DATABASE_RESOURCE_EXHAUSTED_ERROR';
  static override readonly retryable: boolean = true;
  static override readonly httpStatus: number = 503;
  static override readonly grpcStatus: number = 8;
  static override readonly messageEn: string = 'Database resources exhausted';
  static override readonly messageFa: string = 'منابع پایگاه داده تمام شده است';
}

export class DatabaseUnknownOutcomeError extends DatabaseQueryError {
  static override readonly code: string = 'DATABASE_UNKNOWN_OUTCOME_ERROR';
  static override readonly messageEn: string = 'Database statement outcome is unknown';
  static override readonly messageFa: string = 'نتیجه اجرای دستور پایگاه داده نامشخص است';
}

export class DatabaseConfigurationError extends DatabaseError {
  static override readonly code: string = 'DATABASE_CONFIGURATION_ERROR';
  static override readonly messageEn: string = 'Database configuration error';
  static override readonly messageFa: string = 'خطای پیکربندی پایگاه داده';
}

export class CacheError extends BaseError {
  static override readonly code: string = 'CACHE_ERROR';
  static override readonly httpStatus: number = 500;
  static override readonly grpcStatus: number = 13;
  static override readonly messageEn: string = 'Error accessing cache';
  static override readonly messageFa: string = 'خطا در دسترسی به حافظه نهان';
}

export class CacheMissError extends CacheError {
  static override readonly code: string = 'CACHE_MISS';
  static override readonly httpStatus: number = 404;
  static override readonly grpcStatus: number = 5;
  static override readonly messageEn: string = 'Requested data not found in cache: {cacheKey}';
  static override readonly messageFa: string = 'داده درخواستی در حافظه نهان یافت نشد: {cacheKey}';
}

export class CacheUnavailableError extends CacheError {
  static override readonly code: string = 'CACHE_UNAVAILABLE';
  static override readonly httpStatus: number = 503;
  static override readonly grpcStatus: number = 14;
  static override readonly messageEn: string = 'Cache unavailable';
  static override readonly messageFa: string = 'حافظه نهان در دسترس نیست';
}

export class CacheTimeoutError extends CacheError {
  static override readonly code: string = 'CACHE_TIMEOUT';
  static override readonly httpStatus: number = 504;
  static override readonly grpcStatus: number = 4;
  static override readonly messageEn: string = 'Cache operation timed out';
  static override readonly messageFa: string = 'عملیات حافظه نهان با تایم‌اوت مواجه شد';
}

export class CacheAuthenticationError extends CacheError {
  static override readonly code: string = 'CACHE_AUTH_FAILED';
  static override readonly messageEn: string = 'Cache authentication failed';
  static override readonly messageFa: string = 'احراز هویت در حافظه نهان ناموفق بود';
}

export class CacheWrongTypeError extends CacheError {
  static override readonly code: string = 'CACHE_WRONG_TYPE';
  static override readonly messageEn: string = 'Operation against a key holding the wrong kind of value';
  static override readonly messageFa: string = 'کلید مقداری از نوع دیگری دارد';
}
