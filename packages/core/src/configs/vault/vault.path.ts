import { InvalidArgumentError } from '../../models/errors/validation.errors.js';

export function encodeVaultPath(path: string): string {
  const segments = path.split('/').filter((segment) => segment !== '');
  if (segments.some((segment) => segment === '.' || segment === '..')) {
    throw new InvalidArgumentError({ argumentName: 'path' });
  }
  return segments.map((segment) => encodeURIComponent(segment)).join('/');
}
