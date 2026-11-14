export type ErrorDetails = Readonly<Record<string, unknown>>;

export interface ErrorOptions {
  message?: string;
  cause?: unknown;
  code?: string;
}

export abstract class BaseError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly details: ErrorDetails | undefined;

  protected constructor(
    defaults: { code: string; httpStatus: number; message: string },
    details?: ErrorDetails,
    options: ErrorOptions = {},
  ) {
    super(options.message ?? defaults.message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = new.target.name;
    this.code = options.code ?? defaults.code;
    this.httpStatus = defaults.httpStatus;
    this.details = details;
  }
}
