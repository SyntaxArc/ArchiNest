import { InvalidArgumentError } from '@archinest/core';

export const MAX_PRESIGNED_EXPIRES = 604_800;

export function invalidArgument(argumentName: string): InvalidArgumentError {
  return new InvalidArgumentError({ argument: argumentName });
}

export function requireArguments(values: Record<string, unknown>): void {
  for (const [name, value] of Object.entries(values)) {
    if (value === '' || value === undefined || value === null) throw invalidArgument(name);
  }
}

export function requireExpires(expires: number): void {
  if (!Number.isInteger(expires) || expires < 1 || expires > MAX_PRESIGNED_EXPIRES) throw invalidArgument('expires');
}
