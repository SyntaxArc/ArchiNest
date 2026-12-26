import { fillMessage } from './message-template.js';

export type ErrorDetails = Readonly<Record<string, unknown>>;

export interface ErrorOptions {
  message?: string;
  cause?: unknown;
  code?: string;
}

export abstract class BaseError extends Error {
  static readonly code: string = 'UNKNOWN_ERROR';
  static readonly httpStatus: number = 500;
  static readonly grpcStatus: number = 13;
  static readonly retryable: boolean = false;
  static readonly messageEn: string = 'An unknown error occurred';
  static readonly messageFa: string = 'خطای ناشناخته‌ای رخ داده است.';
  readonly code: string;
  readonly httpStatus: number;
  readonly grpcStatus: number;
  readonly retryable: boolean;
  readonly details: ErrorDetails | undefined;

  constructor(details?: ErrorDetails, options: ErrorOptions = {}) {
    const defaults = new.target;
    super(
      options.message ?? fillMessage(defaults.messageEn, details),
      options.cause === undefined ? undefined : { cause: options.cause },
    );
    this.name = defaults.name;
    this.code = options.code ?? defaults.code;
    this.httpStatus = defaults.httpStatus;
    this.grpcStatus = defaults.grpcStatus;
    this.retryable = defaults.retryable;
    this.details = details;
  }
}
