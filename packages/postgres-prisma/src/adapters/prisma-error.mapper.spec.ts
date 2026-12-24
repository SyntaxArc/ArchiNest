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
  DatabaseResourceExhaustedError,
  DatabaseTransactionError,
  NotFoundError,
} from '@archinest/core';
import { describe, expect, it } from 'vitest';
import { isPrismaError, mapPrismaError } from './prisma-error.mapper.js';

function prismaError(name: string, fields: Record<string, unknown> = {}): Error {
  return Object.assign(new Error('Invalid `prisma.account.create()` invocation: SELECT secret FROM "Account"'), { name, ...fields });
}

function request(code: string, meta?: Record<string, unknown>): Error {
  return prismaError('PrismaClientKnownRequestError', { code, meta });
}

function adapterState(code: string, key: 'originalCode' | 'code' = 'originalCode'): Record<string, unknown> {
  return { driverAdapterError: { name: 'DriverAdapterError', cause: { [key]: code, originalMessage: 'driver text' } } };
}

describe('mapPrismaError', () => {
  it.each([
    ['P2002', DatabaseConstraintError, 'DATABASE_CONSTRAINT_ERROR'],
    ['P2003', DatabaseConstraintError, 'DATABASE_CONSTRAINT_ERROR'],
    ['P2011', DatabaseIntegrityError, 'DATABASE_INTEGRITY_ERROR'],
    ['P2025', NotFoundError, 'NOT_FOUND'],
    ['P2034', DatabaseSerializationError, 'DATABASE_SERIALIZATION_ERROR'],
    ['P2024', DatabaseTimeoutError, 'DATABASE_TIMEOUT_ERROR'],
    ['P2028', DatabaseTransactionError, 'DATABASE_TRANSACTION_ERROR'],
    ['P1001', DatabaseConnectionError, 'DATABASE_CONNECTION_ERROR'],
    ['P1002', DatabaseConnectionError, 'DATABASE_CONNECTION_ERROR'],
    ['P1017', DatabaseConnectionError, 'DATABASE_CONNECTION_ERROR'],
    ['P1008', DatabaseTimeoutError, 'DATABASE_TIMEOUT_ERROR'],
  ])('maps request error %s', (code, expected, errorCode) => {
    const original = request(code);
    const mapped = mapPrismaError(original);

    expect(mapped).toBeInstanceOf(expected);
    expect(mapped.code).toBe(errorCode);
    expect(mapped.cause).toBe(original);
  });

  it('maps initialization errors to a connection error', () => {
    expect(mapPrismaError(prismaError('PrismaClientInitializationError'))).toBeInstanceOf(DatabaseConnectionError);
  });

  it('maps validation errors to an invalid argument', () => {
    const mapped = mapPrismaError(prismaError('PrismaClientValidationError'));

    expect(mapped).toBeInstanceOf(InvalidArgumentError);
    expect(mapped.code).toBe('INVALID_ARGUMENT');
  });

  it.each(['PrismaClientUnknownRequestError', 'PrismaClientRustPanicError'])('maps %s to a query error', (name) => {
    expect(mapPrismaError(prismaError(name))).toBeInstanceOf(DatabaseQueryError);
  });

  it('maps an unlisted request code to a query error', () => {
    const mapped = mapPrismaError(request('P2999'));

    expect(mapped).toBeInstanceOf(DatabaseQueryError);
    expect(mapped.code).toBe('DATABASE_QUERY_ERROR');
  });

  it.each([
    ['23505', DatabaseConstraintError],
    ['23502', DatabaseIntegrityError],
    ['22P02', DatabaseQueryError],
    ['53200', DatabaseResourceExhaustedError],
    ['40001', DatabaseSerializationError],
    ['40P01', DatabaseDeadlockError],
    ['57014', DatabaseTimeoutError],
    ['08006', DatabaseConnectionError],
    ['42601', DatabaseQueryError],
  ])('classifies the driver adapter SQLSTATE %s on an unlisted request code', (state, expected) => {
    expect(mapPrismaError(request('P2010', adapterState(state)))).toBeInstanceOf(expected);
  });

  it('reads the SQLSTATE from cause.code when originalCode is absent', () => {
    expect(mapPrismaError(request('P2010', adapterState('57014', 'code')))).toBeInstanceOf(DatabaseTimeoutError);
  });

  it('tells a deadlock from a write conflict', () => {
    expect(mapPrismaError(request('P2034', adapterState('40P01')))).toBeInstanceOf(DatabaseDeadlockError);
  });

  it('lets a listed code win over the SQLSTATE', () => {
    expect(mapPrismaError(request('P2025', adapterState('23505')))).toBeInstanceOf(NotFoundError);
  });

  it('copies target, modelName and field_name only', () => {
    const mapped = mapPrismaError(
      request('P2002', { target: ['email'], modelName: 'Account', field_name: 'email', query: 'SELECT 1', ...adapterState('23505') }),
    );

    expect(mapped.details).toEqual({ target: ['email'], modelName: 'Account', field_name: 'email' });
  });

  it('copies the constraint index and table from the driver adapter cause', () => {
    const meta = {
      modelName: 'Account',
      driverAdapterError: {
        cause: {
          originalCode: '23505',
          originalMessage: 'duplicate key value violates unique constraint "Account_email_key"',
          constraint: { index: 'Account_email_key' },
          table: 'Account',
        },
      },
    };

    expect(mapPrismaError(request('P2002', meta)).details).toEqual({
      modelName: 'Account',
      constraint: 'Account_email_key',
      table: 'Account',
    });
  });

  it('copies constraint fields and the column from the driver adapter cause', () => {
    const meta = {
      driverAdapterError: {
        cause: { originalCode: '23505', constraint: { fields: ['email', 'tenant'] }, table: 'Account', column: 'email' },
      },
    };

    expect(mapPrismaError(request('P2002', meta)).details).toEqual({
      fields: ['email', 'tenant'],
      table: 'Account',
      column: 'email',
    });
  });

  it('ignores constraint shapes and values it does not know', () => {
    const meta = {
      driverAdapterError: {
        cause: { originalCode: '23503', constraint: { foreignKey: {} }, table: 7, column: null, originalMessage: 'driver text' },
      },
    };

    expect(mapPrismaError(request('P2003', meta)).details).toBeUndefined();
    expect(mapPrismaError(request('P2003', { driverAdapterError: { cause: { constraint: 'plain' } } })).details).toBeUndefined();
  });

  it('has no details without metadata', () => {
    expect(mapPrismaError(request('P2002')).details).toBeUndefined();
    expect(mapPrismaError(request('P2002', {})).details).toBeUndefined();
  });

  it('never leaks the Prisma message or driver text', () => {
    const mapped = mapPrismaError(request('P2002', adapterState('23505')));

    expect(mapped.message).toBe(DatabaseConstraintError.defaultMessage);
    expect(JSON.stringify(mapped.details ?? {})).not.toContain('driver text');
  });

  it('returns domain errors unchanged', () => {
    const domain = new NotFoundError();

    expect(mapPrismaError(domain)).toBe(domain);
  });

  it('wraps anything that is not a Prisma error as a query error with the cause', () => {
    const mapped = mapPrismaError('string thrown');

    expect(mapped).toBeInstanceOf(DatabaseQueryError);
    expect(mapped.cause).toBe('string thrown');
    expect(mapPrismaError(new Error('plain'))).toBeInstanceOf(BaseError);
  });
});

describe('isPrismaError', () => {
  it('recognises Prisma client errors by name', () => {
    expect(isPrismaError(request('P2002'))).toBe(true);
    expect(isPrismaError(prismaError('PrismaClientValidationError'))).toBe(true);
    expect(isPrismaError(prismaError('PrismaClientInitializationError'))).toBe(true);
  });

  it('rejects everything else', () => {
    expect(isPrismaError(new Error('x'))).toBe(false);
    expect(isPrismaError(new NotFoundError())).toBe(false);
    expect(isPrismaError(prismaError('QueryFailedError'))).toBe(false);
    expect(isPrismaError(null)).toBe(false);
    expect(isPrismaError('PrismaClientKnownRequestError')).toBe(false);
  });
});
