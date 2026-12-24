import {
  BaseError,
  DatabaseConnectionError,
  DatabaseConstraintError,
  DatabaseDeadlockError,
  DatabaseIntegrityError,
  DatabaseQueryError,
  DatabaseSerializationError,
  DatabaseTimeoutError,
  DatabaseTransactionError,
  InvalidArgumentError,
  NotFoundError,
  classifyByMessage,
  classifySqlState,
  logDriverError,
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
  P2024: DatabaseTimeoutError,
  P2028: DatabaseTransactionError,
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
  const cause = adapterCauseOf(error);
  const code = cause?.['originalCode'] ?? cause?.['code'];
  return typeof code === 'string' ? code : undefined;
}

function adapterCauseOf(error: unknown): Record<string, unknown> | undefined {
  return asRecord(asRecord(metaOf(error)?.['driverAdapterError'])?.['cause']);
}

function names(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const list = value.filter((item): item is string => typeof item === 'string');
  return list.length > 0 ? list : undefined;
}

function copyAdapterDetails(cause: Record<string, unknown>, details: Record<string, unknown>): void {
  const constraint = cause['constraint'];
  const shape = asRecord(constraint);
  if (typeof shape?.['index'] === 'string') details['constraint'] = shape['index'];
  const fields = names(shape?.['fields']);
  if (fields !== undefined) details['fields'] = fields;
  if (typeof cause['table'] === 'string') details['table'] = cause['table'];
  if (typeof cause['column'] === 'string') details['column'] = cause['column'];
}

function describe(error: unknown): ErrorDetails | undefined {
  const meta = metaOf(error);
  if (meta === undefined) return undefined;
  const details: Record<string, unknown> = {};
  for (const key of ['target', 'modelName', 'field_name']) {
    if (meta[key] !== undefined) details[key] = meta[key];
  }
  const cause = adapterCauseOf(error);
  if (cause !== undefined) copyAdapterDetails(cause, details);
  return Object.keys(details).length > 0 ? details : undefined;
}

function textOf(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function driverMessageOf(error: unknown): string | undefined {
  const cause = adapterCauseOf(error);
  return textOf(cause?.['originalMessage']) ?? textOf(cause?.['message']);
}

function requestClassOf(error: unknown): DatabaseErrorClass {
  const code = asRecord(error)?.['code'];
  const state = sqlStateOf(error);
  if (code === 'P2034' && state === '40P01') return DatabaseDeadlockError;
  const listed = typeof code === 'string' ? REQUEST_CODES[code] : undefined;
  if (listed !== undefined) return listed;
  return (
    (state === undefined ? undefined : classifySqlState(state)) ??
    classifyByMessage(driverMessageOf(error) ?? '') ??
    DatabaseQueryError
  );
}

function report(errorClass: DatabaseErrorClass, error: unknown, details: ErrorDetails | undefined): void {
  const code = sqlStateOf(error) ?? textOf(asRecord(error)?.['code']);
  const message = driverMessageOf(error) ?? textOf(asRecord(error)?.['message']);
  const constraint = textOf((details as Record<string, unknown> | undefined)?.['constraint']);
  const table = textOf((details as Record<string, unknown> | undefined)?.['table']);
  logDriverError(errorClass as unknown as typeof BaseError, {
    database: 'postgres',
    ...(code === undefined ? {} : { code }),
    ...(message === undefined ? {} : { message }),
    ...(constraint === undefined ? {} : { constraint }),
    ...(table === undefined ? {} : { table }),
  });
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
  const details = describe(error);
  if (name === INITIALIZATION_ERROR) {
    report(DatabaseConnectionError, error, details);
    return new DatabaseConnectionError(details, { cause: error });
  }
  const errorClass = name === REQUEST_ERROR ? requestClassOf(error) : DatabaseQueryError;
  if (errorClass !== NotFoundError) report(errorClass, error, details);
  return new errorClass(details, { cause: error });
}
