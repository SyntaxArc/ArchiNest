import type { BaseError, ErrorDetails, ErrorOptions } from '../../../models/errors/base.error.js';
import {
  DatabaseConnectionError,
  DatabaseConstraintError,
  DatabaseDeadlockError,
  DatabaseIntegrityError,
  DatabaseQueryError,
  DatabaseResourceExhaustedError,
  DatabaseSerializationError,
  DatabaseTimeoutError,
  DatabaseUnknownOutcomeError,
} from '../../../models/errors/database.errors.js';

export type DatabaseErrorClass = new (details?: ErrorDetails, options?: ErrorOptions) => BaseError;

export const NETWORK_ERROR_CODES: ReadonlySet<string> = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'PROTOCOL_CONNECTION_LOST',
]);

const SQL_STATES: Readonly<Record<string, DatabaseErrorClass>> = {
  '23505': DatabaseConstraintError,
  '23503': DatabaseConstraintError,
  '40001': DatabaseSerializationError,
  '40003': DatabaseUnknownOutcomeError,
  '40P01': DatabaseDeadlockError,
  '55P03': DatabaseTimeoutError,
  '57014': DatabaseTimeoutError,
  '57P01': DatabaseConnectionError,
  '57P02': DatabaseConnectionError,
  '57P03': DatabaseConnectionError,
};

const SQL_STATE_CLASSES: Readonly<Record<string, DatabaseErrorClass>> = {
  '08': DatabaseConnectionError,
  '22': DatabaseQueryError,
  '23': DatabaseIntegrityError,
  '53': DatabaseResourceExhaustedError,
};

export function classifySqlState(code: string): DatabaseErrorClass | undefined {
  const exact = SQL_STATES[code];
  if (exact !== undefined) return exact;
  if (NETWORK_ERROR_CODES.has(code)) return DatabaseConnectionError;
  return /^[0-9][0-9A-Z]{4}$/.test(code) ? SQL_STATE_CLASSES[code.slice(0, 2)] : undefined;
}
