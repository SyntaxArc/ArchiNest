import { encodeVaultPath, InvalidArgumentError } from '@archinest/core';

export function required(value: string, argumentName: string): string {
  if (value === '') throw new InvalidArgumentError({ argument: argumentName });
  return value;
}

export function segment(value: string, argumentName: string): string {
  if (value === '' || value === '.' || value === '..') throw new InvalidArgumentError({ argument: argumentName });
  return encodeURIComponent(value);
}

export function mountPath(mountPoint: string): string {
  return required(encodeVaultPath(mountPoint), 'mount_point');
}
