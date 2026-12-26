import { BaseError } from './base.error.js';

export class NotFoundError extends BaseError {
  static override readonly code: string = 'NOT_FOUND';
  static override readonly httpStatus: number = 404;
  static override readonly grpcStatus: number = 5;
  static override readonly messageEn: string = 'Requested resource not found: {resourceType}';
  static override readonly messageFa: string = 'منبع درخواستی یافت نشد: {resourceType}';
}

export class AlreadyExistsError extends BaseError {
  static override readonly code: string = 'ALREADY_EXISTS';
  static override readonly httpStatus: number = 409;
  static override readonly grpcStatus: number = 6;
  static override readonly messageEn: string = 'Resource already exists: {resourceType}';
  static override readonly messageFa: string = 'منبع از قبل موجود است: {resourceType}';
}

export class ConflictError extends BaseError {
  static override readonly code: string = 'CONFLICT';
  static override readonly httpStatus: number = 409;
  static override readonly grpcStatus: number = 10;
  static override readonly messageEn: string = 'Resource conflict detected';
  static override readonly messageFa: string = 'تعارض در منابع تشخیص داده شد';
}

export class ResourceLockedError extends BaseError {
  static override readonly code: string = 'RESOURCE_LOCKED';
  static override readonly httpStatus: number = 409;
  static override readonly grpcStatus: number = 10;
  static override readonly messageEn: string = 'Resource is currently locked';
  static override readonly messageFa: string = 'منبع در حال حاضر قفل شده است';
}

export class ResourceBusyError extends BaseError {
  static override readonly code: string = 'RESOURCE_BUSY';
  static override readonly httpStatus: number = 409;
  static override readonly grpcStatus: number = 10;
  static override readonly messageEn: string = 'Resource is currently busy';
  static override readonly messageFa: string = 'منبع در حال حاضر مشغول است';
}

export class DataLossError extends BaseError {
  static override readonly code: string = 'DATA_LOSS';
  static override readonly httpStatus: number = 500;
  static override readonly grpcStatus: number = 15;
  static override readonly messageEn: string = 'Critical data loss detected';
  static override readonly messageFa: string = 'از دست دادن اطلاعات حیاتی تشخیص داده شد.';
}

export class InvalidEntityTypeError extends BaseError {
  static override readonly code: string = 'INVALID_ENTITY';
  static override readonly httpStatus: number = 400;
  static override readonly grpcStatus: number = 3;
  static override readonly messageEn: string = 'Invalid entity type';
  static override readonly messageFa: string = 'نوع موجودیت نامعتبر است.';
}

export class FileTooLargeError extends BaseError {
  static override readonly code: string = 'FILE_TOO_LARGE';
  static override readonly httpStatus: number = 400;
  static override readonly grpcStatus: number = 3;
  static override readonly messageEn: string = 'File size exceeds the maximum allowed limit';
  static override readonly messageFa: string = 'حجم فایل از حد مجاز بیشتر است';
}

export class InvalidFileTypeError extends BaseError {
  static override readonly code: string = 'INVALID_FILE_TYPE';
  static override readonly httpStatus: number = 400;
  static override readonly grpcStatus: number = 3;
  static override readonly messageEn: string = 'File type is not supported';
  static override readonly messageFa: string = 'نوع فایل پشتیبانی نمی‌شود';
}

export class QuotaExceededError extends BaseError {
  static override readonly code: string = 'QUOTA_EXCEEDED';
  static override readonly httpStatus: number = 403;
  static override readonly grpcStatus: number = 8;
  static override readonly messageEn: string = 'Storage quota has been exceeded';
  static override readonly messageFa: string = 'سهمیه ذخیره‌سازی به پایان رسیده است';
}

export class ResourceExhaustedError extends BaseError {
  static override readonly code: string = 'RESOURCE_EXHAUSTED';
  static override readonly httpStatus: number = 429;
  static override readonly grpcStatus: number = 8;
  static override readonly messageEn: string = 'Resource limit has been reached';
  static override readonly messageFa: string = 'محدودیت منابع به پایان رسیده است.';
}

export class StorageError extends BaseError {
  static override readonly code: string = 'STORAGE_ERROR';
  static override readonly httpStatus: number = 500;
  static override readonly grpcStatus: number = 13;
  static override readonly messageEn: string = 'Storage access error occurred';
  static override readonly messageFa: string = 'خطا در دسترسی به فضای ذخیره‌سازی';
}
