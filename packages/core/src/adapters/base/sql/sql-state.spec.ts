import { describe, expect, it } from 'vitest';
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
import { classifySqlState } from './sql-state.js';

describe('classifySqlState', () => {
  it.each([
    ['23505', DatabaseConstraintError],
    ['23503', DatabaseConstraintError],
    ['23502', DatabaseIntegrityError],
    ['23514', DatabaseIntegrityError],
    ['23P01', DatabaseIntegrityError],
    ['40001', DatabaseSerializationError],
    ['40P01', DatabaseDeadlockError],
    ['55P03', DatabaseTimeoutError],
    ['57014', DatabaseTimeoutError],
    ['57P01', DatabaseConnectionError],
    ['57P02', DatabaseConnectionError],
    ['57P03', DatabaseConnectionError],
    ['23000', DatabaseIntegrityError],
    ['23001', DatabaseIntegrityError],
    ['22001', DatabaseQueryError],
    ['22P02', DatabaseQueryError],
    ['40003', DatabaseUnknownOutcomeError],
    ['53200', DatabaseResourceExhaustedError],
    ['53300', DatabaseResourceExhaustedError],
    ['53400', DatabaseResourceExhaustedError],
  ])('maps %s to its error class', (code, expected) => {
    expect(classifySqlState(code)).toBe(expected);
  });

  it('maps the connection exception class and network codes to DatabaseConnectionError', () => {
    expect(classifySqlState('08006')).toBe(DatabaseConnectionError);
    expect(classifySqlState('ECONNREFUSED')).toBe(DatabaseConnectionError);
    expect(classifySqlState('EAI_AGAIN')).toBe(DatabaseConnectionError);
  });

  it('returns undefined for anything else', () => {
    expect(classifySqlState('42P01')).toBeUndefined();
    expect(classifySqlState('ER_DUP_ENTRY')).toBeUndefined();
    expect(classifySqlState('')).toBeUndefined();
  });
});
