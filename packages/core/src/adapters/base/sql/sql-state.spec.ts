import { describe, expect, it } from 'vitest';
import {
  DatabaseConnectionError,
  DatabaseConstraintError,
  DatabaseDeadlockError,
  DatabaseIntegrityError,
  DatabaseSerializationError,
  DatabaseTimeoutError,
} from '../../../models/errors/database.errors.js';
import { InvalidArgumentError } from '../../../models/errors/validation.errors.js';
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
    ['53300', DatabaseConnectionError],
    ['53400', DatabaseConnectionError],
  ])('maps %s to its error class', (code, expected) => {
    expect(classifySqlState(code)).toBe(expected);
  });

  it('maps the data exception class to InvalidArgumentError', () => {
    expect(classifySqlState('22001')).toBe(InvalidArgumentError);
    expect(classifySqlState('22P02')).toBe(InvalidArgumentError);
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
