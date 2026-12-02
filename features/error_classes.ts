import * as core from '@archinest/core';
import { BaseError } from '@archinest/core';
import type { ErrorDetails, ErrorOptions } from '@archinest/core';

export type DomainErrorConstructor = (new (details?: ErrorDetails, options?: ErrorOptions) => BaseError) & {
  readonly defaultMessage: string;
  readonly code: string;
  readonly httpStatus: number;
};

export function domainErrorNames(): string[] {
  return Object.entries(core)
    .filter(([, value]) => typeof value === 'function' && value.prototype instanceof BaseError)
    .map(([name]) => name)
    .sort();
}

export function domainErrorClass(name: string): DomainErrorConstructor {
  const found = (core as unknown as Record<string, unknown>)[name];
  if (typeof found !== 'function' || !(found.prototype instanceof BaseError)) {
    throw new Error(`${name} is not a BaseError subclass exported by @archinest/core`);
  }
  return found as DomainErrorConstructor;
}

export function createDomainError(name: string, details?: ErrorDetails, options?: ErrorOptions): BaseError {
  if (name === 'InvalidPasswordError') {
    const requirements = (details?.['requirements'] as string[] | undefined) ?? ['a digit'];
    return new core.InvalidPasswordError(requirements, options);
  }
  return new (domainErrorClass(name))(details, options);
}
