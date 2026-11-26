import {
  BaseError,
  DatabaseConnectionError,
  DatabaseConstraintError,
  DatabaseDeadlockError,
  DatabaseIntegrityError,
  DatabaseQueryError,
  DatabaseSerializationError,
  DatabaseTimeoutError,
  InvalidArgumentError,
  NotFoundError,
} from '@archinest/core';
import { EntityNotFoundError, QueryFailedError, TypeORMError } from 'typeorm';
import { describe, expect, it } from 'vitest';
import { isDatabaseError, mapTypeOrmError } from './typeorm-error.mapper.js';

function failed(driver: Record<string, unknown>): QueryFailedError {
  return new QueryFailedError('SELECT 1', [], Object.assign(new Error('driver says no'), driver));
}

describe('mapTypeOrmError', () => {
  it('maps a unique violation to DatabaseConstraintError and keeps the cause', () => {
    const error = failed({
      code: '23505',
      constraint: 'users_email_key',
      table: 'users',
      detail: 'Key (email)=(a@b.c) already exists.',
    });

    const mapped = mapTypeOrmError(error);

    expect(mapped).toBeInstanceOf(DatabaseConstraintError);
    expect(mapped.httpStatus).toBe(409);
    expect(mapped.cause).toBe(error);
    expect(mapped.details).toEqual({ constraint: 'users_email_key', table: 'users', fields: ['email'] });
    expect(JSON.stringify(mapped.details)).not.toContain('a@b.c');
  });

  it('reads composite unique keys', () => {
    const mapped = mapTypeOrmError(failed({ code: '23505', detail: 'Key (tenant_id, email)=(1, x) already exists.' }));

    expect(mapped.details).toEqual({ fields: ['tenant_id', 'email'] });
  });

  it.each([
    ['23503', DatabaseConstraintError, 'DATABASE_CONSTRAINT_ERROR'],
    ['23P01', DatabaseIntegrityError, 'DATABASE_INTEGRITY_ERROR'],
    ['23502', DatabaseIntegrityError, 'DATABASE_INTEGRITY_ERROR'],
    ['23514', DatabaseIntegrityError, 'DATABASE_INTEGRITY_ERROR'],
    ['22P02', InvalidArgumentError, 'INVALID_ARGUMENT'],
    ['22001', InvalidArgumentError, 'INVALID_ARGUMENT'],
    ['40001', DatabaseSerializationError, 'DATABASE_SERIALIZATION_ERROR'],
    ['40P01', DatabaseDeadlockError, 'DATABASE_DEADLOCK_ERROR'],
    ['55P03', DatabaseTimeoutError, 'DATABASE_TIMEOUT_ERROR'],
    ['57014', DatabaseTimeoutError, 'DATABASE_TIMEOUT_ERROR'],
    ['57P01', DatabaseConnectionError, 'DATABASE_CONNECTION_ERROR'],
    ['53300', DatabaseConnectionError, 'DATABASE_CONNECTION_ERROR'],
    ['08006', DatabaseConnectionError, 'DATABASE_CONNECTION_ERROR'],
  ])('maps postgres state %s', (code, expected, errorCode) => {
    const mapped = mapTypeOrmError(failed({ code }));

    expect(mapped).toBeInstanceOf(expected);
    expect(mapped.code).toBe(errorCode);
  });

  it.each([
    ['ER_DUP_ENTRY', DatabaseConstraintError],
    ['ER_NO_REFERENCED_ROW_2', DatabaseConstraintError],
    ['ER_ROW_IS_REFERENCED_2', DatabaseConstraintError],
    ['ER_BAD_NULL_ERROR', DatabaseIntegrityError],
    ['ER_LOCK_DEADLOCK', DatabaseDeadlockError],
    ['SQLITE_CONSTRAINT_UNIQUE', DatabaseConstraintError],
    ['SQLITE_CONSTRAINT_PRIMARYKEY', DatabaseConstraintError],
    ['SQLITE_CONSTRAINT_FOREIGNKEY', DatabaseConstraintError],
    ['SQLITE_CONSTRAINT_NOTNULL', DatabaseIntegrityError],
  ])('maps mysql and sqlite code %s', (code, expected) => {
    expect(mapTypeOrmError(failed({ code }))).toBeInstanceOf(expected);
  });

  it.each([
    [2627, DatabaseConstraintError],
    [2601, DatabaseConstraintError],
    [547, DatabaseConstraintError],
    [515, DatabaseIntegrityError],
  ])('maps sql server number %s', (number, expected) => {
    expect(mapTypeOrmError(failed({ number }))).toBeInstanceOf(expected);
  });

  it('maps EntityNotFoundError to NotFoundError', () => {
    const error = new EntityNotFoundError('User', { uuid: 'x' });

    const mapped = mapTypeOrmError(error);

    expect(mapped).toBeInstanceOf(NotFoundError);
    expect(mapped.cause).toBe(error);
  });

  it('maps connection failures raised outside a query', () => {
    const refused = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' });
    const pool = new Error('timeout exceeded when trying to connect');

    expect(mapTypeOrmError(refused).code).toBe('DATABASE_CONNECTION_ERROR');
    expect(mapTypeOrmError(pool).code).toBe('DATABASE_CONNECTION_ERROR');
  });

  it('falls back to a generic database query error', () => {
    const query = failed({ code: '42P01' });
    const mapped = mapTypeOrmError(query);

    expect(mapped).toBeInstanceOf(DatabaseQueryError);
    expect(mapped.code).toBe('DATABASE_QUERY_ERROR');
    expect(mapped.cause).toBe(query);
    expect(mapTypeOrmError(new TypeORMError('weird')).code).toBe('DATABASE_QUERY_ERROR');
    expect(mapTypeOrmError('string thrown').cause).toBe('string thrown');
  });

  it('never leaks the driver message', () => {
    const mapped = mapTypeOrmError(failed({ code: '57014' }));

    expect(mapped.message).toBe(DatabaseTimeoutError.defaultMessage);
  });

  it('returns domain errors unchanged', () => {
    const domain = new NotFoundError();

    expect(mapTypeOrmError(domain)).toBe(domain);
  });
});

describe('isDatabaseError', () => {
  it('recognises driver, typeorm and entity-not-found errors', () => {
    expect(isDatabaseError(failed({ code: '23505' }))).toBe(true);
    expect(isDatabaseError(new TypeORMError('x'))).toBe(true);
    expect(isDatabaseError(new EntityNotFoundError('User', {}))).toBe(true);
    expect(isDatabaseError(Object.assign(new Error('raw'), { code: '23505', severity: 'ERROR' }))).toBe(true);
    expect(isDatabaseError(Object.assign(new Error('raw'), { code: 'ER_DUP_ENTRY' }))).toBe(true);
  });

  it('leaves domain errors and unrelated errors alone', () => {
    expect(isDatabaseError(new NotFoundError())).toBe(false);
    expect(isDatabaseError(new Error('boom'))).toBe(false);
    expect(isDatabaseError(Object.assign(new Error('fs'), { code: 'EPERM' }))).toBe(false);
    expect(isDatabaseError(Object.assign(new Error('net'), { code: 'ECONNRESET' }))).toBe(false);
    expect(isDatabaseError(undefined)).toBe(false);
  });

  it('is exposed as BaseError subclass instances after mapping', () => {
    expect(mapTypeOrmError(failed({ code: '23505' }))).toBeInstanceOf(BaseError);
  });
});
