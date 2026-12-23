import { BaseError } from '../../models/errors/base.error.js';
import { InternalError } from '../../models/errors/system.errors.js';
import { invalidArgumentFromValidation, isValidationErrors } from './validation.js';

export interface ResolveErrorOptions {
  validationErrorsAsInternal?: boolean;
}

export function resolveError(error: unknown, options: ResolveErrorOptions = {}): BaseError {
  if (error instanceof BaseError) return error;
  if (options.validationErrorsAsInternal !== true && isValidationErrors(error)) return invalidArgumentFromValidation(error);
  return new InternalError(undefined, { cause: error });
}
