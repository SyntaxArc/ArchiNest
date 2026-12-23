import {
  BaseError,
  DatabaseConnectionError,
  DatabaseConstraintError,
  DatabaseDeadlockError,
  DatabaseIntegrityError,
  DatabaseQueryError,
  DatabaseResourceExhaustedError,
  DatabaseTimeoutError,
  InvalidArgumentError,
  NETWORK_ERROR_CODES,
  NotFoundError,
  classifySqlState,
} from '@archinest/core';
import type { DatabaseErrorClass, ErrorDetails } from '@archinest/core';
import { TypeORMError } from 'typeorm';

interface DriverFields {
  code?: unknown;
  errno?: unknown;
  number?: unknown;
  constraint?: unknown;
  table?: unknown;
  column?: unknown;
  detail?: unknown;
  message?: unknown;
}

const OTHER_CODES: Readonly<Record<string, DatabaseErrorClass>> = {
  ER_DUP_ENTRY: DatabaseConstraintError,
  ER_DUP_KEY: DatabaseConstraintError,
  ER_NO_REFERENCED_ROW: DatabaseConstraintError,
  ER_NO_REFERENCED_ROW_2: DatabaseConstraintError,
  ER_ROW_IS_REFERENCED: DatabaseConstraintError,
  ER_ROW_IS_REFERENCED_2: DatabaseConstraintError,
  ER_BAD_NULL_ERROR: DatabaseIntegrityError,
  ER_CHECK_CONSTRAINT_VIOLATED: DatabaseIntegrityError,
  ER_LOCK_DEADLOCK: DatabaseDeadlockError,
  ER_LOCK_WAIT_TIMEOUT: DatabaseTimeoutError,
  ER_QUERY_TIMEOUT: DatabaseTimeoutError,
  ER_NO_DEFAULT_FOR_FIELD: DatabaseIntegrityError,
  ER_OUTOFMEMORY: DatabaseResourceExhaustedError,
  ER_OUT_OF_SORTMEMORY: DatabaseResourceExhaustedError,
  ER_CON_COUNT_ERROR: DatabaseResourceExhaustedError,
  ER_OUT_OF_RESOURCES: DatabaseResourceExhaustedError,
  PROTOCOL_CONNECTION_LOST: DatabaseConnectionError,
  ER_DATA_TOO_LONG: InvalidArgumentError,
  ER_TRUNCATED_WRONG_VALUE: InvalidArgumentError,
  ER_OUT_OF_RANGE_VALUE: InvalidArgumentError,
  SQLITE_CONSTRAINT: DatabaseConstraintError,
  SQLITE_CONSTRAINT_TRIGGER: DatabaseConstraintError,
  SQLITE_CANTOPEN: DatabaseConnectionError,
  SQLITE_CONSTRAINT_UNIQUE: DatabaseConstraintError,
  SQLITE_CONSTRAINT_PRIMARYKEY: DatabaseConstraintError,
  SQLITE_CONSTRAINT_FOREIGNKEY: DatabaseConstraintError,
  SQLITE_CONSTRAINT_NOTNULL: DatabaseIntegrityError,
  SQLITE_CONSTRAINT_CHECK: DatabaseIntegrityError,
  SQLITE_BUSY: DatabaseTimeoutError,
  SQLITE_LOCKED: DatabaseTimeoutError,
};

const MSSQL_NUMBERS: Readonly<Record<number, DatabaseErrorClass>> = {
  2627: DatabaseConstraintError,
  2601: DatabaseConstraintError,
  547: DatabaseConstraintError,
  515: DatabaseIntegrityError,
  1205: DatabaseDeadlockError,
  1222: DatabaseTimeoutError,
};

const MYSQL_MEMORY_MESSAGE = /mem(?:ory)?\b.*\bexceed(?:ed|s)?\b.*\blimit|memory limit exceeded|mem usage has exceed|out of memory/is;
const MYSQL_SYNTAX_MESSAGE = /error in your sql syntax/i;

const POOL_TIMEOUT = /timeout exceeded when trying to connect|connection terminated|Connection terminated/i;

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;
}

function messageOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function driverErrorOf(error: unknown, strict: boolean): DriverFields | undefined {
  const record = asRecord(error);
  if (record === undefined) return undefined;
  if (record['name'] === 'QueryFailedError') return asRecord(record['driverError']) ?? {};
  const nested = asRecord(record['driverError']);
  if (nested !== undefined) return nested;
  const code = record['code'];
  if (typeof code === 'string') {
    if (typeof record['severity'] === 'string') return record;
    if (code.startsWith('ER_') || code.startsWith('SQLITE_')) return record;
    if (!strict && NETWORK_ERROR_CODES.has(code)) return record;
  }
  if (typeof record['number'] === 'number' && typeof record['class'] === 'number') return record;
  if (!strict && POOL_TIMEOUT.test(messageOf(record['message']))) return record;
  return undefined;
}

function classify(driver: DriverFields): DatabaseErrorClass | undefined {
  const code = typeof driver.code === 'string' ? driver.code : undefined;
  if (code !== undefined) {
    const mapped = classifySqlState(code) ?? OTHER_CODES[code];
    if (mapped !== undefined) return mapped;
  }
  const message = messageOf(driver.message);
  if (typeof driver.errno === 'number' && !MYSQL_SYNTAX_MESSAGE.test(message) && MYSQL_MEMORY_MESSAGE.test(message)) {
    return DatabaseResourceExhaustedError;
  }
  if (typeof driver.number === 'number') {
    const mapped = MSSQL_NUMBERS[driver.number];
    if (mapped !== undefined) return mapped;
  }
  if (POOL_TIMEOUT.test(messageOf(driver.message))) return DatabaseConnectionError;
  return undefined;
}

function firstGroup(detail: unknown): string[] | undefined {
  if (typeof detail !== 'string') return undefined;
  const match = /\(([^)]*)\)/.exec(detail);
  if (match === null || match[1] === undefined) return undefined;
  return match[1].split(',').map((field) => field.trim().replace(/^"|"$/g, ''));
}

function describe(driver: DriverFields): ErrorDetails {
  const details: Record<string, unknown> = {};
  if (typeof driver.constraint === 'string') details['constraint'] = driver.constraint;
  if (typeof driver.table === 'string') details['table'] = driver.table;
  if (typeof driver.column === 'string') details['column'] = driver.column;
  const fields = firstGroup(driver.detail);
  if (fields !== undefined) details['fields'] = fields;
  return details;
}

const QUERY_CANCELED = '57014';

function build(errorClass: DatabaseErrorClass, driver: DriverFields, cause: unknown): BaseError {
  const bare = errorClass === DatabaseConnectionError || driver.code === QUERY_CANCELED;
  return new errorClass(bare ? undefined : describe(driver), { cause });
}

function isEntityNotFound(error: unknown): boolean {
  return asRecord(error)?.['name'] === 'EntityNotFoundError';
}

export function isDatabaseError(error: unknown): boolean {
  if (error instanceof BaseError) return false;
  return error instanceof TypeORMError || isEntityNotFound(error) || driverErrorOf(error, true) !== undefined;
}

export function mapTypeOrmError(error: unknown): BaseError {
  if (error instanceof BaseError) return error;
  if (isEntityNotFound(error)) return new NotFoundError(undefined, { cause: error });
  const driver = driverErrorOf(error, false);
  if (driver !== undefined) {
    const errorClass = classify(driver);
    if (errorClass !== undefined) return build(errorClass, driver, error);
  }
  return new DatabaseQueryError(undefined, { cause: error });
}
