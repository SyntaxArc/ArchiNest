import { describe, expect, it, vi } from 'vitest';
import {
  ConfigError,
  DatabaseConnectionError,
  InvalidArgumentError,
  InvalidCredentialsError,
  loadEnv,
  NotFoundError,
  ScyllaDBConfigSection,
  ServiceUnavailableError,
} from '@archinest/core';
import cassandra from 'cassandra-driver';
import { ScyllaDBAdapter } from '../adapters/scylladb.adapter.js';
import { buildClientOptions } from './client-options.js';
import { toScyllaDBError } from './error-mapping.js';
import { PreparedCache } from './prepared-cache.js';
import { ScyllaDBRetryPolicy } from './retry.js';
import { createKeyspaceStatement, insertStatement, selectStatement, updateStatement } from './statements.js';

const { errors, types } = cassandra;

function responseError(code: number, message = 'failed'): Error {
  const ResponseError = errors.ResponseError as unknown as new (code: number, message: string) => Error;
  return Object.assign(new ResponseError(code, message), { code });
}

function load(env: Record<string, string>): ScyllaDBConfigSection {
  return loadEnv({ SCYLLADB: new ScyllaDBConfigSection() }, env).SCYLLADB;
}

describe('ScyllaDBConfigSection', () => {
  it('reads lists, the replication map and optional numbers from the environment', () => {
    const config = load({
      SCYLLADB__CONTACT_POINTS: '["a","b"]',
      SCYLLADB__REPLICATION__CONFIG: '{"dc1":3,"dc2":2}',
      SCYLLADB__SPECULATIVE_EXECUTION__DELAY: '0.5',
    });
    expect(config.CONTACT_POINTS).toEqual(['a', 'b']);
    expect(config.REPLICATION.CONFIG).toEqual({ dc1: 3, dc2: 2 });
    expect(config.SPECULATIVE_EXECUTION.DELAY).toBe(0.5);
  });

  it('keeps the password out of enumerable fields', () => {
    const config = load({ SCYLLADB__USERNAME: 'app', SCYLLADB__PASSWORD: 'hunter2' });
    expect(JSON.stringify(config)).not.toContain('hunter2');
  });

  it.each<Record<string, string>>([
    { SCYLLADB__USERNAME: 'app' },
    { SCYLLADB__TLS__CERT_FILE: '/tmp/cert' },
    { SCYLLADB__TLS__CA_FILE: '/tmp/ca' },
    { SCYLLADB__CONSISTENCY_LEVEL: 'MOST' },
    { SCYLLADB__REPLICATION__CONFIG: '{}' },
    { SCYLLADB__REPLICATION__CONFIG: 'three' },
    { SCYLLADB__CONTACT_POINTS: '[]' },
  ])('rejects %o', (env) => {
    expect(() => load(env)).toThrow(ConfigError);
  });
});

describe('CQL statements', () => {
  it('binds every value and appends a validated TTL', () => {
    expect(insertStatement('users', { id: 1, name: 'a' }, 60, true)).toEqual({
      query: 'INSERT INTO users (id, name) VALUES (?, ?) IF NOT EXISTS USING TTL 60',
      params: [1, 'a'],
    });
    expect(updateStatement('users', { name: 'b' }, { id: 1 }, undefined)).toEqual({
      query: 'UPDATE users SET name = ? WHERE id = ?',
      params: ['b', 1],
    });
  });

  it('rejects identifiers that could change the statement', () => {
    expect(() => selectStatement('users; DROP TABLE x', undefined, undefined, undefined)).toThrow(InvalidArgumentError);
    expect(() => selectStatement('users', ['name FROM other'], undefined, undefined)).toThrow(InvalidArgumentError);
    expect(() => insertStatement('users', {}, undefined, false)).toThrow(InvalidArgumentError);
    expect(() => insertStatement('users', { id: 1 }, 1.5, false)).toThrow(InvalidArgumentError);
  });

  it('uses the configured datacentres or an explicit factor for a keyspace', () => {
    const config = load({ SCYLLADB__REPLICATION__CONFIG: '{"dc1":3}' });
    expect(createKeyspaceStatement(config, 'app', undefined)).toEqual({
      query: "CREATE KEYSPACE IF NOT EXISTS app WITH replication = {'class': 'NetworkTopologyStrategy', 'dc1': 3}",
      singleReplica: false,
    });
    config.REPLICATION.STRATEGY = 'SimpleStrategy';
    expect(createKeyspaceStatement(config, 'app', undefined).singleReplica).toBe(true);
  });
});

describe('ScyllaDBRetryPolicy', () => {
  const retryConfig = (changes: Partial<ScyllaDBConfigSection['RETRY']> = {}) => Object.assign(new ScyllaDBConfigSection().RETRY, changes);
  const timeout = responseError(types.responseErrorCodes.overloaded);
  const retries = (error: unknown, idempotent: boolean) =>
    new ScyllaDBRetryPolicy(retryConfig()).delayFor(error, 0, idempotent) !== undefined;

  it('backs off exponentially up to the maximum and then gives up', () => {
    const policy = new ScyllaDBRetryPolicy(retryConfig({ MAX_NUM_RETRIES: 3, MIN_INTERVAL: 1, MAX_INTERVAL: 3 }));
    expect([0, 1, 2, 3].map((retry) => policy.delayFor(timeout, retry, true))).toEqual([1000, 2000, 3000, undefined]);
  });

  it('does not replay a write that is not idempotent', () => {
    expect(new ScyllaDBRetryPolicy(retryConfig()).delayFor(timeout, 0, false)).toBeUndefined();
  });

  it('replays a write timeout only when the batch log failed', () => {
    const writeTimeout = responseError(types.responseErrorCodes.writeTimeout);
    expect(retries(Object.assign(writeTimeout, { writeType: 'SIMPLE' }), true)).toBe(false);
    expect(retries(Object.assign(writeTimeout, { writeType: 'BATCH_LOG' }), false)).toBe(true);
  });

  it.each([
    [2, 2, 0, true],
    [1, 2, 0, false],
    [2, 2, 1, false],
  ])('retries a read timeout with %i of %i replies and data %i: %s', (received, blockFor, isDataPresent, expected) => {
    const readTimeout = Object.assign(responseError(types.responseErrorCodes.readTimeout), { received, blockFor, isDataPresent });
    expect(retries(readTimeout, true)).toBe(expected);
  });

  it('moves an idempotent request on after a lost connection or a bootstrapping node', () => {
    const lost = Object.assign(new Error('socket closed'), { isSocketError: true });
    for (const error of [lost, responseError(types.responseErrorCodes.isBootstrapping)]) {
      expect(retries(error, true)).toBe(true);
      expect(retries(error, false)).toBe(false);
    }
    expect(retries(responseError(types.responseErrorCodes.unavailableException), false)).toBe(true);
  });

  it('never retries with the fallthrough policy or on a syntax error', () => {
    expect(new ScyllaDBRetryPolicy(retryConfig({ POLICY: 'FALLTHROUGH' })).delayFor(timeout, 0, true)).toBeUndefined();
    expect(new ScyllaDBRetryPolicy(retryConfig()).delayFor(responseError(types.responseErrorCodes.syntaxError), 0, true)).toBeUndefined();
  });
});

describe('toScyllaDBError', () => {
  it('names a missing table and keeps the driver error as cause', () => {
    const cause = responseError(types.responseErrorCodes.invalid, 'unconfigured table orders');
    const mapped = toScyllaDBError(cause, 'select', 10);
    expect(mapped).toBeInstanceOf(NotFoundError);
    expect(mapped.details).toEqual({ resourceType: 'table', tableName: 'orders' });
    expect(mapped.cause).toBe(cause);
  });

  it('reports rejected credentials found inside a NoHostAvailable error', () => {
    const inner = { 'node:9042': new errors.AuthenticationError('bad credentials') };
    expect(toScyllaDBError(new errors.NoHostAvailableError(inner), 'connect', 10)).toBeInstanceOf(InvalidCredentialsError);
  });

  it('falls back to a connection error while connecting', () => {
    expect(toScyllaDBError(new Error('boom'), 'connect', 10)).toBeInstanceOf(DatabaseConnectionError);
  });
});

describe('buildClientOptions', () => {
  it('verifies the server certificate unless told otherwise', async () => {
    const config = new ScyllaDBConfigSection();
    config.TLS.IS_ENABLED = true;
    expect((await buildClientOptions(config)).sslOptions).toMatchObject({ rejectUnauthorized: true, minVersion: 'TLSv1.2' });
    config.TLS.VERIFY_MODE = 'CERT_NONE';
    config.TLS.CHECK_HOSTNAME = false;
    const insecure = (await buildClientOptions(config)).sslOptions as { rejectUnauthorized: boolean; checkServerIdentity: () => unknown };
    expect(insecure.rejectUnauthorized).toBe(false);
    expect(insecure.checkServerIdentity()).toBeUndefined();
  });

  it('translates every discovered address to the first contact point', async () => {
    const config = load({ SCYLLADB__ADDRESS_TRANSLATION_ENABLED: 'true', SCYLLADB__CONTACT_POINTS: 'gateway' });
    const translator = (await buildClientOptions(config)).policies.addressResolution;
    const translated = vi.fn();
    translator?.translate('10.0.0.7', 9042, translated);
    expect(translated).toHaveBeenCalledWith('gateway:9042');
  });
});

describe('reconnection attempts', () => {
  it('stops retrying a node after MAX_ATTEMPTS delays', async () => {
    const config = new ScyllaDBConfigSection();
    config.RECONNECTION.POLICY = 'CONSTANT';
    config.RECONNECTION.MAX_ATTEMPTS = 2;

    const schedule = (await buildClientOptions(config)).policies.reconnection?.newSchedule();

    expect([schedule?.next().value, schedule?.next().value, schedule?.next().value]).toEqual([1000, 1000, 2 ** 31 - 1]);
  });
});

describe('PreparedCache', () => {
  it('reuses entries, evicts the least recently used and forgets failures', async () => {
    const cache = new PreparedCache<number>(2, 60);
    let loads = 0;
    const next = async () => (loads += 1);
    await cache.get('a', next);
    await cache.get('b', next);
    await cache.get('a', next);
    await cache.get('c', next);
    expect(await cache.get('a', next)).toBe(1);
    expect(await cache.get('b', next)).toBe(4);
    await expect(cache.get('d', () => Promise.reject(new Error('no')))).rejects.toThrow('no');
    expect(await cache.get('d', next)).toBe(5);
  });
});

describe('ScyllaDBAdapter without a cluster', () => {
  it('maps an unreachable node, then stays disconnected', async () => {
    const config = load({ SCYLLADB__PORT: '1', SCYLLADB__CONNECT_TIMEOUT: '1' });
    const adapter = new ScyllaDBAdapter(config);
    await expect(adapter.connect()).rejects.toBeInstanceOf(ServiceUnavailableError);
    expect(adapter.isConnected()).toBe(false);
    await expect(adapter.select('users')).rejects.toBeInstanceOf(ServiceUnavailableError);
    await expect(adapter.healthCheck()).resolves.toMatchObject({ status: 'unhealthy', error: 'unavailable' });
  });

  it('refuses a configuration that does not validate', () => {
    const config = Object.assign(new ScyllaDBConfigSection(), { USERNAME: 'app' });
    expect(() => new ScyllaDBAdapter(config)).toThrow(InvalidArgumentError);
  });
});
