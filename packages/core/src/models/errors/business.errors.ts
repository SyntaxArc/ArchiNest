import { BaseError } from './base.error.js';

export class InvalidStateError extends BaseError {
  static override readonly code: string = 'INVALID_STATE';
  static override readonly httpStatus: number = 409;
  static override readonly grpcStatus: number = 9;
  static override readonly messageEn: string = 'Invalid state for the requested operation';
  static override readonly messageFa: string = 'وضعیت نامعتبر برای عملیات درخواستی';
}

export class FailedPreconditionError extends BaseError {
  static override readonly code: string = 'FAILED_PRECONDITION';
  static override readonly httpStatus: number = 412;
  static override readonly grpcStatus: number = 9;
  static override readonly messageEn: string = 'Operation preconditions not met';
  static override readonly messageFa: string = 'پیش‌نیازهای عملیات برآورده نشده است.';
}

export class BusinessRuleViolationError extends BaseError {
  static override readonly code: string = 'BUSINESS_RULE_VIOLATION';
  static override readonly httpStatus: number = 409;
  static override readonly grpcStatus: number = 9;
  static override readonly messageEn: string = 'Business rule violation';
  static override readonly messageFa: string = 'نقض قوانین کسب و کار';
}

export class InvalidOperationError extends BaseError {
  static override readonly code: string = 'INVALID_OPERATION';
  static override readonly httpStatus: number = 403;
  static override readonly grpcStatus: number = 7;
  static override readonly messageEn: string = 'Operation is not allowed in the current context';
  static override readonly messageFa: string = 'عملیات در وضعیت فعلی مجاز نیست';
}

export class InsufficientFundsError extends BaseError {
  static override readonly code: string = 'INSUFFICIENT_FUNDS';
  static override readonly httpStatus: number = 402;
  static override readonly grpcStatus: number = 9;
  static override readonly messageEn: string = 'Insufficient funds for the operation';
  static override readonly messageFa: string = 'موجودی ناکافی برای عملیات';
}

export class InsufficientBalanceError extends BaseError {
  static override readonly code: string = 'INSUFFICIENT_BALANCE';
  static override readonly httpStatus: number = 402;
  static override readonly grpcStatus: number = 9;
  static override readonly messageEn: string = 'Insufficient balance for operation';
  static override readonly messageFa: string = 'عدم موجودی کافی برای عملیات.';
}

export class MaintenanceModeError extends BaseError {
  static override readonly code: string = 'MAINTENANCE_MODE';
  static override readonly httpStatus: number = 503;
  static override readonly grpcStatus: number = 14;
  static override readonly messageEn: string = 'System is currently in maintenance mode';
  static override readonly messageFa: string = 'سیستم در حال حاضر در حالت تعمیر و نگهداری است';
}
