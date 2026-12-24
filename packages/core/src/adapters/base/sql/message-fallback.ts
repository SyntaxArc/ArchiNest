import {
  DatabaseConnectionError,
  DatabaseConstraintError,
  DatabaseDeadlockError,
  DatabaseIntegrityError,
  DatabaseTimeoutError,
  DatabaseTransactionError,
} from '../../../models/errors/database.errors.js';
import type { DatabaseErrorClass } from './sql-state.js';

const MESSAGE_FALLBACKS: readonly (readonly [string, DatabaseErrorClass])[] = [
  ['database is locked', DatabaseDeadlockError],
  ['timeout', DatabaseTimeoutError],
  ['integrity', DatabaseIntegrityError],
  ['constraint', DatabaseConstraintError],
  ['connection', DatabaseConnectionError],
  ['transaction', DatabaseTransactionError],
];

export function classifyByMessage(message: string): DatabaseErrorClass | undefined {
  const lowered = message.toLowerCase();
  return MESSAGE_FALLBACKS.find(([keyword]) => lowered.includes(keyword))?.[1];
}
