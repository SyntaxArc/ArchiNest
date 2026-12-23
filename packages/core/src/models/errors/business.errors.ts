import { BaseError } from './base.error.js';

export class InvalidStateError extends BaseError {
  static override readonly code: string = 'INVALID_STATE';
  static override readonly httpStatus: number = 409;
  static override readonly grpcStatus: number = 9;
  static override readonly defaultMessage: string = 'Invalid state for the requested operation';
}

export class FailedPreconditionError extends BaseError {
  static override readonly code: string = 'FAILED_PRECONDITION';
  static override readonly httpStatus: number = 412;
  static override readonly grpcStatus: number = 9;
  static override readonly defaultMessage: string = 'Operation preconditions not met';
}

export class BusinessRuleViolationError extends BaseError {
  static override readonly code: string = 'BUSINESS_RULE_VIOLATION';
  static override readonly httpStatus: number = 409;
  static override readonly grpcStatus: number = 9;
  static override readonly defaultMessage: string = 'Business rule violation';
}

export class InvalidOperationError extends BaseError {
  static override readonly code: string = 'INVALID_OPERATION';
  static override readonly httpStatus: number = 403;
  static override readonly grpcStatus: number = 7;
  static override readonly defaultMessage: string = 'Operation is not allowed in the current context';
}

export class InsufficientFundsError extends BaseError {
  static override readonly code: string = 'INSUFFICIENT_FUNDS';
  static override readonly httpStatus: number = 402;
  static override readonly grpcStatus: number = 9;
  static override readonly defaultMessage: string = 'Insufficient funds for the operation';
}

export class InsufficientBalanceError extends BaseError {
  static override readonly code: string = 'INSUFFICIENT_BALANCE';
  static override readonly httpStatus: number = 402;
  static override readonly grpcStatus: number = 9;
  static override readonly defaultMessage: string = 'Insufficient balance for operation';
}

export class MaintenanceModeError extends BaseError {
  static override readonly code: string = 'MAINTENANCE_MODE';
  static override readonly httpStatus: number = 503;
  static override readonly grpcStatus: number = 14;
  static override readonly defaultMessage: string = 'System is currently in maintenance mode';
}
