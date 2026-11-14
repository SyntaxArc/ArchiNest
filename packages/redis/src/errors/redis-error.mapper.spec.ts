import { BaseError, InternalError, toErrorBody } from '@archinest/core';
import { describe, expect, it } from 'vitest';
import {
  CacheAuthenticationError,
  CacheError,
  CacheTimeoutError,
  CacheUnavailableError,
  CacheWrongTypeError,
  LockNotAcquiredError,
  RateLimitExceededError,
} from './cache.errors.js';
import { describeError, guarded, toCacheError } from './redis-error.mapper.js';

function reply(message: string, command = 'get'): Error {
  return Object.assign(new Error(message), { name: 'ReplyError', command: { name: command } });
}

function failure(message: string, extra: Record<string, unknown> = {}, name = 'Error'): Error {
  return Object.assign(new Error(message), { name }, extra);
}

describe('toCacheError', () => {
  it('maps server replies by their prefix', () => {
    expect(toCacheError(reply('WRONGTYPE Operation against a key holding the wrong kind of value'))).toBeInstanceOf(
      CacheWrongTypeError,
    );
    expect(toCacheError(reply('NOAUTH Authentication required.'))).toBeInstanceOf(CacheAuthenticationError);
    expect(toCacheError(reply('WRONGPASS invalid username-password pair'))).toBeInstanceOf(CacheAuthenticationError);
    expect(toCacheError(reply('NOPERM this user has no permissions'))).toBeInstanceOf(CacheAuthenticationError);
    expect(toCacheError(reply('LOADING Redis is loading the dataset in memory'))).toBeInstanceOf(CacheUnavailableError);
    expect(toCacheError(reply('READONLY You can\'t write against a read only replica.'))).toBeInstanceOf(
      CacheUnavailableError,
    );
    expect(toCacheError(reply('CLUSTERDOWN The cluster is down'))).toBeInstanceOf(CacheUnavailableError);
  });

  it('maps other replies to a plain CacheError carrying the command', () => {
    const mapped = toCacheError(reply('ERR value is not an integer or out of range', 'incrby'));

    expect(mapped).toBeInstanceOf(CacheError);
    expect(mapped.constructor).toBe(CacheError);
    expect(mapped.details).toMatchObject({ command: 'INCRBY', replyPrefix: 'ERR' });
  });

  it('maps connection failures to CacheUnavailableError', () => {
    for (const code of ['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EPIPE', 'EAI_AGAIN']) {
      expect(toCacheError(failure(`connect ${code}`, { code }))).toBeInstanceOf(CacheUnavailableError);
    }
    expect(toCacheError(failure('Connection is closed.'))).toBeInstanceOf(CacheUnavailableError);
    expect(toCacheError(failure('max retries', {}, 'MaxRetriesPerRequestError'))).toBeInstanceOf(
      CacheUnavailableError,
    );
    expect(toCacheError(failure('all failed', {}, 'ClusterAllFailedError'))).toBeInstanceOf(CacheUnavailableError);
  });

  it('maps timeouts to CacheTimeoutError', () => {
    expect(toCacheError(failure('Command timed out'))).toBeInstanceOf(CacheTimeoutError);
    expect(toCacheError(failure('connect ETIMEDOUT', { code: 'ETIMEDOUT' }))).toBeInstanceOf(CacheTimeoutError);
  });

  it('looks inside an AggregateError', () => {
    const aggregate = new AggregateError([failure('connect ECONNREFUSED ::1:6379', { code: 'ECONNREFUSED' })], '');

    const mapped = toCacheError(aggregate);

    expect(mapped).toBeInstanceOf(CacheUnavailableError);
    expect(mapped.details).toMatchObject({ error: 'connect ECONNREFUSED ::1:6379', errorCode: 'ECONNREFUSED' });
    expect(describeError(aggregate)).toBe('connect ECONNREFUSED ::1:6379');
  });

  it('keeps the original error as the cause', () => {
    const original = reply('WRONGTYPE nope');

    expect(toCacheError(original).cause).toBe(original);
  });

  it('wraps unknown failures and non errors', () => {
    expect(toCacheError(new Error('boom'))).toBeInstanceOf(CacheError);
    const mapped = toCacheError('plain string');
    expect(mapped).toBeInstanceOf(CacheError);
    expect(mapped.cause).toBe('plain string');
  });

  it('returns an existing CacheError unchanged', () => {
    const existing = new CacheTimeoutError();

    expect(toCacheError(existing)).toBe(existing);
  });

  it('never leaks credentials that are not in the error', () => {
    const mapped = toCacheError(reply('WRONGPASS invalid username-password pair'));

    expect(JSON.stringify(mapped.details)).not.toContain('password=');
  });
});

describe('guarded', () => {
  it('passes values through', async () => {
    await expect(guarded(async () => 5)).resolves.toBe(5);
  });

  it('rethrows mapped errors', async () => {
    await expect(
      guarded(async () => {
        throw reply('NOAUTH Authentication required.');
      }),
    ).rejects.toBeInstanceOf(CacheAuthenticationError);
  });
});

describe('error taxonomy', () => {
  it('extends the core BaseError with stable codes and statuses', () => {
    const expectations: [BaseError, string, number][] = [
      [new CacheError(), 'CACHE_ERROR', 500],
      [new CacheUnavailableError(), 'CACHE_UNAVAILABLE', 503],
      [new CacheTimeoutError(), 'CACHE_TIMEOUT', 504],
      [new CacheAuthenticationError(), 'CACHE_AUTH_FAILED', 500],
      [new CacheWrongTypeError(), 'CACHE_WRONG_TYPE', 500],
      [new LockNotAcquiredError({ lock: 'x' }), 'LOCK_NOT_ACQUIRED', 409],
      [new RateLimitExceededError(7), 'RATE_LIMIT_EXCEEDED', 429],
    ];

    for (const [error, code, status] of expectations) {
      expect(error).toBeInstanceOf(BaseError);
      expect(error.code).toBe(code);
      expect(error.httpStatus).toBe(status);
    }
    expect(new CacheUnavailableError()).toBeInstanceOf(CacheError);
    expect(new CacheUnavailableError()).not.toBeInstanceOf(InternalError);
  });

  it('exposes a retry hint and a client safe body on rate limiting', () => {
    const error = new RateLimitExceededError(12, { limit: 5 });

    expect(error.retryAfterSeconds).toBe(12);
    expect(toErrorBody(error)).toEqual({
      statusCode: 429,
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Rate limit exceeded',
      details: { retryAfterSeconds: 12, limit: 5 },
    });
  });

  it('hides server side cache failures from clients', () => {
    expect(toErrorBody(new CacheUnavailableError({ error: 'connect ECONNREFUSED 10.0.0.5:6379' }))).toEqual({
      statusCode: 503,
      code: 'CACHE_UNAVAILABLE',
      message: 'Internal server error',
    });
  });

  it('allows overriding the code and keeps the name of the subclass', () => {
    class SessionStoreDown extends CacheUnavailableError {
      constructor() {
        super(undefined, { code: 'SESSION_STORE_DOWN' });
      }
    }

    const error = new SessionStoreDown();

    expect(error.code).toBe('SESSION_STORE_DOWN');
    expect(error.name).toBe('SessionStoreDown');
  });
});
