import { BaseError } from './base.error.js';

export class NotFoundError extends BaseError {
  static override readonly code: string = 'NOT_FOUND';
  static override readonly httpStatus: number = 404;
  static override readonly grpcStatus: number = 5;
  static override readonly defaultMessage: string = 'Requested resource not found: {resourceType}';
}

export class AlreadyExistsError extends BaseError {
  static override readonly code: string = 'ALREADY_EXISTS';
  static override readonly httpStatus: number = 409;
  static override readonly grpcStatus: number = 6;
  static override readonly defaultMessage: string = 'Resource already exists: {resourceType}';
}

export class ConflictError extends BaseError {
  static override readonly code: string = 'CONFLICT';
  static override readonly httpStatus: number = 409;
  static override readonly grpcStatus: number = 10;
  static override readonly defaultMessage: string = 'Resource conflict detected';
}

export class ResourceLockedError extends BaseError {
  static override readonly code: string = 'RESOURCE_LOCKED';
  static override readonly httpStatus: number = 409;
  static override readonly grpcStatus: number = 10;
  static override readonly defaultMessage: string = 'Resource is currently locked';
}

export class ResourceBusyError extends BaseError {
  static override readonly code: string = 'RESOURCE_BUSY';
  static override readonly httpStatus: number = 409;
  static override readonly grpcStatus: number = 10;
  static override readonly defaultMessage: string = 'Resource is currently busy';
}

export class DataLossError extends BaseError {
  static override readonly code: string = 'DATA_LOSS';
  static override readonly httpStatus: number = 500;
  static override readonly grpcStatus: number = 15;
  static override readonly defaultMessage: string = 'Critical data loss detected';
}

export class InvalidEntityTypeError extends BaseError {
  static override readonly code: string = 'INVALID_ENTITY';
  static override readonly httpStatus: number = 400;
  static override readonly grpcStatus: number = 3;
  static override readonly defaultMessage: string = 'Invalid entity type';
}

export class FileTooLargeError extends BaseError {
  static override readonly code: string = 'FILE_TOO_LARGE';
  static override readonly httpStatus: number = 400;
  static override readonly grpcStatus: number = 3;
  static override readonly defaultMessage: string = 'File size exceeds the maximum allowed limit';
}

export class InvalidFileTypeError extends BaseError {
  static override readonly code: string = 'INVALID_FILE_TYPE';
  static override readonly httpStatus: number = 400;
  static override readonly grpcStatus: number = 3;
  static override readonly defaultMessage: string = 'File type is not supported';
}

export class QuotaExceededError extends BaseError {
  static override readonly code: string = 'QUOTA_EXCEEDED';
  static override readonly httpStatus: number = 403;
  static override readonly grpcStatus: number = 8;
  static override readonly defaultMessage: string = 'Storage quota has been exceeded';
}

export class ResourceExhaustedError extends BaseError {
  static override readonly code: string = 'RESOURCE_EXHAUSTED';
  static override readonly httpStatus: number = 429;
  static override readonly grpcStatus: number = 8;
  static override readonly defaultMessage: string = 'Resource limit has been reached';
}

export class StorageError extends BaseError {
  static override readonly code: string = 'STORAGE_ERROR';
  static override readonly httpStatus: number = 500;
  static override readonly grpcStatus: number = 13;
  static override readonly defaultMessage: string = 'Storage access error occurred';
}
