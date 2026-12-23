import { ValidationError } from 'class-validator';
import { InvalidArgumentError, RequestValidationError } from '../../models/errors/validation.errors.js';

export interface FormattedValidationError {
  field: string;
  message: string;
  value?: string;
  type?: string;
}

export interface FormatValidationErrorsOptions {
  includeType?: boolean;
  includeInput?: boolean;
}

export function isValidationErrors(value: unknown): value is ValidationError[] {
  return Array.isArray(value) && value.length > 0 && value.every((item) => item instanceof ValidationError);
}

export function formatValidationErrors(
  errors: readonly ValidationError[],
  options: FormatValidationErrorsOptions = {},
  parent = '',
): FormattedValidationError[] {
  return errors.flatMap((error) => {
    const field = parent === '' ? error.property : `${parent}.${error.property}`;
    const own = Object.entries(error.constraints ?? {}).map(([type, message]) => {
      const formatted: FormattedValidationError = { field, message };
      if (options.includeInput === true) formatted.value = String(error.value ?? '');
      if (options.includeType === true) formatted.type = type;
      return formatted;
    });
    return [...own, ...formatValidationErrors(error.children ?? [], options, field)];
  });
}

function detailsFor(errors: readonly ValidationError[]): Record<string, unknown> {
  const validationErrors = formatValidationErrors(errors, { includeType: true });
  return { argument: 'request_validation', validationErrors, errorCount: validationErrors.length };
}

export function invalidArgumentFromValidation(errors: readonly ValidationError[]): InvalidArgumentError {
  return new InvalidArgumentError(detailsFor(errors), { cause: errors });
}

export function requestValidationError(errors: readonly ValidationError[]): RequestValidationError {
  return new RequestValidationError(detailsFor(errors), { cause: errors });
}

export async function requestValidation<T>(action: () => T | Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (isValidationErrors(error)) throw invalidArgumentFromValidation(error);
    throw error;
  }
}
