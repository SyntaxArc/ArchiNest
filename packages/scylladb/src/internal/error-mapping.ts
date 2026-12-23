import {
  BaseError,
  ConfigurationError,
  ConnectionTimeoutError,
  DatabaseConnectionError,
  DatabaseQueryError,
  InvalidArgumentError,
  InvalidCredentialsError,
  NetworkError,
  NotFoundError,
  ServiceUnavailableError,
} from '@archinest/core';
import { driver } from './driver.js';

const SERVICE = 'ScyllaDB';
const UNCONFIGURED_TABLE = /unconfigured table\s+"?([A-Za-z0-9_.]+)/i;

function byResponseCode(code: number, operation: string, timeout: number, cause: Error): BaseError | undefined {
  const codes = driver.types.responseErrorCodes;
  if (code === codes.unavailableException || code === codes.isBootstrapping) return new ServiceUnavailableError({ service: SERVICE }, { cause });
  if (code === codes.readTimeout || code === codes.writeTimeout) return new ConnectionTimeoutError({ service: SERVICE, timeout }, { cause });
  if (code === codes.badCredentials) return new InvalidCredentialsError({}, { cause });
  const invalid: number[] = [codes.syntaxError, codes.invalid, codes.unauthorized, codes.configError, codes.alreadyExists];
  if (invalid.includes(code)) return new InvalidArgumentError({ argumentName: operation }, { cause });
  if (code === codes.protocolError) return new ConfigurationError({ operation: 'scylladb', reason: 'Protocol error' }, { cause });
  return undefined;
}

function isSocketError(error: Error): boolean {
  if ((error as Error & { isSocketError?: boolean }).isSocketError === true) return true;
  const code = (error as NodeJS.ErrnoException).code;
  return typeof code === 'string' && code.startsWith('E');
}

function byType(error: Error, operation: string, timeout: number): BaseError | undefined {
  const { errors } = driver;
  if (error instanceof errors.NoHostAvailableError) {
    const inner = Object.values((error as Error & { innerErrors?: Record<string, unknown> }).innerErrors ?? {});
    if (inner.length > 0 && inner.every((item) => item instanceof errors.AuthenticationError)) {
      return new InvalidCredentialsError({}, { cause: error });
    }
    return new ServiceUnavailableError({ service: SERVICE }, { cause: error });
  }
  if (error instanceof errors.OperationTimedOutError) return new ConnectionTimeoutError({ service: SERVICE, timeout }, { cause: error });
  if (error instanceof errors.AuthenticationError) return new InvalidCredentialsError({}, { cause: error });
  if (error instanceof errors.ResponseError) return byResponseCode(error.code, operation, timeout, error);
  if (error instanceof errors.ArgumentError || error instanceof TypeError) return new InvalidArgumentError({ argumentName: operation }, { cause: error });
  if (error instanceof errors.NotSupportedError) return new ConfigurationError({ operation: 'scylladb', reason: 'Protocol error' }, { cause: error });
  return isSocketError(error) ? new NetworkError({ service: SERVICE }, { cause: error }) : undefined;
}

export function toScyllaDBError(error: unknown, operation: string, timeout: number): BaseError {
  if (error instanceof BaseError) return error;
  const cause = error instanceof Error ? error : new Error(String(error));
  const table = UNCONFIGURED_TABLE.exec(cause.message)?.[1];
  if (table !== undefined) return new NotFoundError({ resourceType: 'table', tableName: table }, { cause });
  const mapped = byType(cause, operation, timeout);
  if (mapped !== undefined) return mapped;
  if (operation.toLowerCase().includes('connect')) return new DatabaseConnectionError({ database: 'scylladb' }, { cause });
  return new DatabaseQueryError({ database: 'scylladb' }, { cause });
}
