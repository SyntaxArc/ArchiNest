import {
  AlreadyExistsError,
  BaseError,
  ConflictError,
  InternalError,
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
  it('maps a unique violation to AlreadyExistsError and keeps the cause', () => {
    const error = failed({
      code: '23505',
      constraint: 'users_email_key',
      table: 'users',
      detail: 'Key (email)=(a@b.c) already exists.',
    });

    const mapped = mapTypeOrmError(error);

    expect(mapped).toBeInstanceOf(AlreadyExistsError);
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
    ['23503', ConflictError, 'CONFLICT'],
    ['23P01', ConflictError, 'CONFLICT'],
    ['23502', InvalidArgumentError, 'INVALID_ARGUMENT'],
    ['23514', InvalidArgumentError, 'INVALID_ARGUMENT'],
    ['22P02', InvalidArgumentError, 'INVALID_ARGUMENT'],
    ['22001', InvalidArgumentError, 'INVALID_ARGUMENT'],
    ['40001', ConflictError, 'SERIALIZATION_FAILURE'],
    ['40P01', ConflictError, 'DEADLOCK_DETECTED'],
    ['55P03', ConflictError, 'LOCK_NOT_AVAILABLE'],
    ['57014', InternalError, 'DATABASE_TIMEOUT'],
    ['57P01', InternalError, 'DATABASE_UNAVAILABLE'],
    ['53300', InternalError, 'DATABASE_UNAVAILABLE'],
    ['08006', InternalError, 'DATABASE_UNAVAILABLE'],
  ])('maps postgres state %s', (code, expected, errorCode) => {
    const mapped = mapTypeOrmError(failed({ code }));

    expect(mapped).toBeInstanceOf(expected);
    expect(mapped.code).toBe(errorCode);
  });

  it.each([
    ['ER_DUP_ENTRY', AlreadyExistsError],
    ['ER_NO_REFERENCED_ROW_2', ConflictError],
    ['ER_ROW_IS_REFERENCED_2', ConflictError],
    ['ER_BAD_NULL_ERROR', InvalidArgumentError],
    ['ER_LOCK_DEADLOCK', ConflictError],
    ['SQLITE_CONSTRAINT_UNIQUE', AlreadyExistsError],
    ['SQLITE_CONSTRAINT_PRIMARYKEY', AlreadyExistsError],
    ['SQLITE_CONSTRAINT_FOREIGNKEY', ConflictError],
    ['SQLITE_CONSTRAINT_NOTNULL', InvalidArgumentError],
  ])('maps mysql and sqlite code %s', (code, expected) => {
    expect(mapTypeOrmError(failed({ code }))).toBeInstanceOf(expected);
  });

  it.each([
    [2627, AlreadyExistsError],
    [2601, AlreadyExistsError],
    [547, ConflictError],
    [515, InvalidArgumentError],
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

    expect(mapTypeOrmError(refused).code).toBe('DATABASE_UNAVAILABLE');
    expect(mapTypeOrmError(pool).code).toBe('DATABASE_UNAVAILABLE');
  });

  it('falls back to a generic internal error', () => {
    const query = failed({ code: '42P01' });
    const mapped = mapTypeOrmError(query);

    expect(mapped).toBeInstanceOf(InternalError);
    expect(mapped.code).toBe('DATABASE_ERROR');
    expect(mapped.cause).toBe(query);
    expect(mapTypeOrmError(new TypeORMError('weird')).code).toBe('DATABASE_ERROR');
    expect(mapTypeOrmError('string thrown').cause).toBe('string thrown');
  });

  it('never leaks the driver message', () => {
    const mapped = mapTypeOrmError(failed({ code: '57014' }));

    expect(mapped.message).toBe('Internal system error occurred');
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
