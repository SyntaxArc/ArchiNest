import {
  BaseError,
  DatabaseConnectionError,
  DatabaseConstraintError,
  DatabaseIntegrityError,
  DatabaseQueryError,
  DatabaseSerializationError,
  DatabaseTimeoutError,
  InvalidArgumentError,
  NotFoundError,
  classifySqlState,
} from '@archinest/core';
import type { DatabaseErrorClass, ErrorDetails } from '@archinest/core';

const REQUEST_ERROR = 'PrismaClientKnownRequestError';
const INITIALIZATION_ERROR = 'PrismaClientInitializationError';
const VALIDATION_ERROR = 'PrismaClientValidationError';

const REQUEST_CODES: Readonly<Record<string, DatabaseErrorClass>> = {
  P2002: DatabaseConstraintError,
  P2003: DatabaseConstraintError,
  P2011: DatabaseIntegrityError,
  P2025: NotFoundError,
  P2034: DatabaseSerializationError,
  P2024: DatabaseConnectionError,
  P1001: DatabaseConnectionError,
  P1002: DatabaseConnectionError,
  P1017: DatabaseConnectionError,
  P1008: DatabaseTimeoutError,
};

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;
}

function nameOf(error: unknown): string | undefined {
  const name = asRecord(error)?.['name'];
  return typeof name === 'string' ? name : undefined;
}

function metaOf(error: unknown): Record<string, unknown> | undefined {
  return asRecord(asRecord(error)?.['meta']);
}

function sqlStateOf(error: unknown): string | undefined {
  const cause = asRecord(asRecord(metaOf(error)?.['driverAdapterError'])?.['cause']);
  const code = cause?.['originalCode'] ?? cause?.['code'];
  return typeof code === 'string' ? code : undefined;
}

function describe(error: unknown): ErrorDetails | undefined {
  const meta = metaOf(error);
  if (meta === undefined) return undefined;
  const details: Record<string, unknown> = {};
  for (const key of ['target', 'modelName', 'field_name']) {
    if (meta[key] !== undefined) details[key] = meta[key];
  }
  return Object.keys(details).length > 0 ? details : undefined;
}

function requestClassOf(error: unknown): DatabaseErrorClass {
  const code = asRecord(error)?.['code'];
  const listed = typeof code === 'string' ? REQUEST_CODES[code] : undefined;
  if (listed !== undefined) return listed;
  const state = sqlStateOf(error);
  return (state === undefined ? undefined : classifySqlState(state)) ?? DatabaseQueryError;
}

export function isPrismaError(error: unknown): boolean {
  if (error instanceof BaseError) return false;
  return nameOf(error)?.startsWith('PrismaClient') === true;
}

export function mapPrismaError(error: unknown): BaseError {
  if (error instanceof BaseError) return error;
  if (!isPrismaError(error)) return new DatabaseQueryError(undefined, { cause: error });
  const name = nameOf(error);
  if (name === VALIDATION_ERROR) return new InvalidArgumentError(undefined, { cause: error });
  if (name === INITIALIZATION_ERROR) return new DatabaseConnectionError(describe(error), { cause: error });
  const errorClass = name === REQUEST_ERROR ? requestClassOf(error) : DatabaseQueryError;
  return new errorClass(describe(error), { cause: error });
}
