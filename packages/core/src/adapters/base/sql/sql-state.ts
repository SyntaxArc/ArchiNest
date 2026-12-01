import type { BaseError, ErrorDetails, ErrorOptions } from '../../../models/errors/base.error.js';
import {
  DatabaseConnectionError,
  DatabaseConstraintError,
  DatabaseDeadlockError,
  DatabaseIntegrityError,
  DatabaseSerializationError,
  DatabaseTimeoutError,
} from '../../../models/errors/database.errors.js';
import { InvalidArgumentError } from '../../../models/errors/validation.errors.js';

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
  '23502': DatabaseIntegrityError,
  '23514': DatabaseIntegrityError,
  '23P01': DatabaseIntegrityError,
  '40001': DatabaseSerializationError,
  '40P01': DatabaseDeadlockError,
  '55P03': DatabaseTimeoutError,
  '57014': DatabaseTimeoutError,
  '57P01': DatabaseConnectionError,
  '57P02': DatabaseConnectionError,
  '57P03': DatabaseConnectionError,
  '53300': DatabaseConnectionError,
  '53400': DatabaseConnectionError,
};

export function classifySqlState(code: string): DatabaseErrorClass | undefined {
  const exact = SQL_STATES[code];
  if (exact !== undefined) return exact;
  if (/^22[0-9A-Z]{3}$/.test(code)) return InvalidArgumentError;
  if (/^08[0-9A-Z]{3}$/.test(code)) return DatabaseConnectionError;
  if (NETWORK_ERROR_CODES.has(code)) return DatabaseConnectionError;
  return undefined;
}
