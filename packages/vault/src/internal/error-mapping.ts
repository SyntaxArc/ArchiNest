import {
  BaseError,
  ConfigurationError,
  InvalidArgumentError,
  NetworkError,
  NotFoundError,
  PermissionDeniedError,
  UnavailableError,
  VaultRequestError,
  VaultStatusError,
} from '@archinest/core';
import { Logger } from '@nestjs/common';

const UNAVAILABLE = [429, 500, 502, 503, 504];
const logger = new Logger('VaultAdapter');

export function isDenied(error: unknown): boolean {
  return error instanceof VaultStatusError && (error.status === 401 || error.status === 403);
}

export function mapVaultError(error: unknown, operation: string): BaseError {
  if (error instanceof BaseError) return error;
  const options = { cause: error };
  if (error instanceof VaultRequestError) return new NetworkError({ service: 'Vault' }, options);
  if (error instanceof VaultStatusError) {
    if (error.status === 404) {
      const resourceType = operation === 'get_dynamic_credentials' ? 'vault_role' : 'vault_secret';
      return new NotFoundError({ resourceType }, options);
    }
    if (isDenied(error)) {
      return new PermissionDeniedError({ details: `Permission denied for Vault operation: ${operation}` }, options);
    }
    if (error.status === 400) return new InvalidArgumentError({ argumentName: operation }, options);
    if (UNAVAILABLE.includes(error.status)) {
      logger.warn(`Vault unavailable during ${operation}: status ${error.status}`);
      return new UnavailableError({ resourceType: 'Vault', operation }, options);
    }
  }
  logger.warn(`Vault operation ${operation} failed: ${error instanceof Error ? error.message : 'unknown error'}`);
  return new ConfigurationError({ operation, reason: 'Vault operation failed' }, options);
}
