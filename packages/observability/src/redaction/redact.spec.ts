import { describe, expect, it } from 'vitest';
import { isSensitiveKey, redactHeaders, redactSensitive, redactUrl } from './redact.js';

describe('redactSensitive', () => {
  it('censors sensitive keys case-insensitively by substring, at any depth', () => {
    const input = {
      user: 'ali',
      Password: 'hunter2',
      nested: { apiKey: 'k', refresh_token: 't', list: [{ Authorization: 'Bearer x', ok: 1 }] },
    };

    expect(redactSensitive(input)).toEqual({
      user: 'ali',
      Password: '***',
      nested: { apiKey: '***', refresh_token: '***', list: [{ Authorization: '***', ok: 1 }] },
    });
  });

  it('does not mutate its input', () => {
    const input = { password: 'x', child: { token: 'y' } };

    redactSensitive(input);

    expect(input).toEqual({ password: 'x', child: { token: 'y' } });
  });

  it('honours custom fields and censor', () => {
    expect(redactSensitive({ iban: 'DE89', name: 'x' }, { fields: ['iban'], censor: '[hidden]' })).toEqual({
      iban: '[hidden]',
      name: 'x',
    });
  });

  it('survives circular structures and depth limits', () => {
    const loop: Record<string, unknown> = { name: 'a' };
    loop['self'] = loop;
    const deep = { a: { b: { c: { d: 1 } } } };

    expect(redactSensitive(loop)).toEqual({ name: 'a', self: '[Circular]' });
    expect(redactSensitive(deep, { maxDepth: 2 })).toEqual({ a: { b: '[Truncated]' } });
  });

  it('keeps repeated non-circular references intact', () => {
    const shared = { id: 1 };

    expect(redactSensitive({ a: shared, b: shared })).toEqual({ a: { id: 1 }, b: { id: 1 } });
  });

  it('turns errors into plain objects with stack, own properties and the cause chain', () => {
    const cause = new Error('socket closed');
    const error = Object.assign(new Error('failed', { cause }), { token: 'abc', code: 'E_FAIL' });

    const result = redactSensitive(error) as unknown as Record<string, unknown>;

    expect(result['type']).toBe('Error');
    expect(result['message']).toBe('failed');
    expect(result['token']).toBe('***');
    expect(result['code']).toBe('E_FAIL');
    expect(typeof result['stack']).toBe('string');
    expect((result['cause'] as Record<string, unknown>)['message']).toBe('socket closed');
  });

  it('leaves dates and primitives untouched', () => {
    const date = new Date(0);

    expect(redactSensitive(date)).toBe(date);
    expect(redactSensitive('text')).toBe('text');
    expect(redactSensitive(null)).toBeNull();
  });
});

describe('isSensitiveKey', () => {
  it('matches substrings and ignores empty fields', () => {
    expect(isSensitiveKey('X-Api-Key', ['api-key'])).toBe(true);
    expect(isSensitiveKey('username', ['', 'password'])).toBe(false);
  });
});

describe('redactHeaders', () => {
  it('censors credentials in header maps', () => {
    expect(redactHeaders({ authorization: 'Bearer x', cookie: 'a=b', accept: 'json' })).toEqual({
      authorization: '***',
      cookie: '***',
      accept: 'json',
    });
  });
});

describe('redactUrl', () => {
  it('censors sensitive query parameters only', () => {
    expect(redactUrl('/cb?code=1&access_token=abc%20d&page=2')).toBe('/cb?code=1&access_token=***&page=2');
    expect(redactUrl('/plain')).toBe('/plain');
    expect(redactUrl('/x?flag&secret=1')).toBe('/x?flag&secret=***');
  });

  it('decodes encoded keys before matching', () => {
    expect(redactUrl('/x?api%5Fkey=1')).toBe('/x?api%5Fkey=***');
  });
});

describe('redaction of key spellings and objects', () => {
  it('matches camel case, upper case and dashed spellings', () => {
    for (const key of ['privateKey', 'PRIVATE_KEY', 'private-key', 'x-api-key', 'sessionId', 'csrfToken']) {
      expect(isSensitiveKey(key), key).toBe(true);
    }
    expect(isSensitiveKey('userName')).toBe(false);
  });

  it('walks class instances, maps, sets and toJSON results', () => {
    class Credentials {
      readonly login = 'ali';
      readonly password = 'hunter2';
    }
    const value = {
      instance: new Credentials(),
      map: new Map([['privateKey', 'k']]),
      set: new Set([new Credentials()]),
      json: { toJSON: () => ({ token: 't' }) },
      at: new Date(0),
    };

    expect(redactSensitive(value)).toEqual({
      instance: { login: 'ali', password: '***' },
      map: { privateKey: '***' },
      set: [{ login: 'ali', password: '***' }],
      json: { token: '***' },
      at: new Date(0),
    });
  });
});
