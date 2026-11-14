import {
  AlreadyExistsError,
  BaseError,
  ConflictError,
  InternalError,
  InvalidArgumentError,
  NotFoundError,
} from '@archinest/core';
import type { ErrorDetails } from '@archinest/core';
import { TypeORMError } from 'typeorm';

type Kind =
  | 'unique'
  | 'foreign-key'
  | 'not-null'
  | 'check'
  | 'exclusion'
  | 'invalid-data'
  | 'serialization'
  | 'deadlock'
  | 'lock'
  | 'timeout'
  | 'unavailable';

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

const POSTGRES_STATES: Readonly<Record<string, Kind>> = {
  '23505': 'unique',
  '23503': 'foreign-key',
  '23502': 'not-null',
  '23514': 'check',
  '23P01': 'exclusion',
  '40001': 'serialization',
  '40P01': 'deadlock',
  '55P03': 'lock',
  '57014': 'timeout',
  '57P01': 'unavailable',
  '57P02': 'unavailable',
  '57P03': 'unavailable',
  '53300': 'unavailable',
  '53400': 'unavailable',
};

const OTHER_CODES: Readonly<Record<string, Kind>> = {
  ER_DUP_ENTRY: 'unique',
  ER_DUP_KEY: 'unique',
  ER_NO_REFERENCED_ROW: 'foreign-key',
  ER_NO_REFERENCED_ROW_2: 'foreign-key',
  ER_ROW_IS_REFERENCED: 'foreign-key',
  ER_ROW_IS_REFERENCED_2: 'foreign-key',
  ER_BAD_NULL_ERROR: 'not-null',
  ER_CHECK_CONSTRAINT_VIOLATED: 'check',
  ER_LOCK_DEADLOCK: 'deadlock',
  ER_LOCK_WAIT_TIMEOUT: 'lock',
  ER_DATA_TOO_LONG: 'invalid-data',
  ER_TRUNCATED_WRONG_VALUE: 'invalid-data',
  ER_OUT_OF_RANGE_VALUE: 'invalid-data',
  SQLITE_CONSTRAINT_UNIQUE: 'unique',
  SQLITE_CONSTRAINT_PRIMARYKEY: 'unique',
  SQLITE_CONSTRAINT_FOREIGNKEY: 'foreign-key',
  SQLITE_CONSTRAINT_NOTNULL: 'not-null',
  SQLITE_CONSTRAINT_CHECK: 'check',
  SQLITE_BUSY: 'lock',
  SQLITE_LOCKED: 'lock',
};

const MSSQL_NUMBERS: Readonly<Record<number, Kind>> = {
  2627: 'unique',
  2601: 'unique',
  547: 'foreign-key',
  515: 'not-null',
  1205: 'deadlock',
  1222: 'lock',
};

const NETWORK_CODES: ReadonlySet<string> = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'PROTOCOL_CONNECTION_LOST',
]);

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
    if (!strict && NETWORK_CODES.has(code)) return record;
  }
  if (typeof record['number'] === 'number' && typeof record['class'] === 'number') return record;
  if (!strict && POOL_TIMEOUT.test(messageOf(record['message']))) return record;
  return undefined;
}

function classify(driver: DriverFields): Kind | undefined {
  const code = typeof driver.code === 'string' ? driver.code : undefined;
  if (code !== undefined) {
    const exact = POSTGRES_STATES[code] ?? OTHER_CODES[code];
    if (exact !== undefined) return exact;
    if (/^22[0-9A-Z]{3}$/.test(code)) return 'invalid-data';
    if (/^08[0-9A-Z]{3}$/.test(code)) return 'unavailable';
    if (NETWORK_CODES.has(code)) return 'unavailable';
  }
  if (typeof driver.number === 'number') {
    const mapped = MSSQL_NUMBERS[driver.number];
    if (mapped !== undefined) return mapped;
  }
  if (POOL_TIMEOUT.test(messageOf(driver.message))) return 'unavailable';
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

function build(kind: Kind, driver: DriverFields, cause: unknown): BaseError {
  const details = describe(driver);
  switch (kind) {
    case 'unique':
      return new AlreadyExistsError(details, { cause });
    case 'foreign-key':
      return new ConflictError(details, { cause });
    case 'exclusion':
      return new ConflictError(details, { cause });
    case 'not-null':
    case 'check':
    case 'invalid-data':
      return new InvalidArgumentError(details, { cause });
    case 'serialization':
      return new ConflictError(details, { cause, code: 'SERIALIZATION_FAILURE' });
    case 'deadlock':
      return new ConflictError(details, { cause, code: 'DEADLOCK_DETECTED' });
    case 'lock':
      return new ConflictError(details, { cause, code: 'LOCK_NOT_AVAILABLE' });
    case 'timeout':
      return new InternalError(undefined, { cause, code: 'DATABASE_TIMEOUT' });
    case 'unavailable':
      return new InternalError(undefined, { cause, code: 'DATABASE_UNAVAILABLE' });
  }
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
    const kind = classify(driver);
    if (kind !== undefined) return build(kind, driver, error);
  }
  return new InternalError(undefined, { cause: error, code: 'DATABASE_ERROR' });
}
