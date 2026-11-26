import {
  CacheAuthenticationError,
  CacheError,
  CacheUnavailableError,
  CacheWrongTypeError,
  RedisConfigSection,
} from '@archinest/core';
import { describe, expect, it } from 'vitest';
import {
  adapterOver,
  clusterAdapter,
  fake,
  fakeCluster,
  replyError,
  spy,
} from '../../test/support/fake-redis.js';

describe('RedisAdapter composition', () => {
  it('reads through the reader and writes through the writer', async () => {
    const writer = fake({ set: async () => 'OK', incrby: async () => 2 });
    const reader = fake({ get: async () => 'from-replica' });
    const adapter = adapterOver(writer, reader);

    expect(await adapter.strings.get('k')).toBe('from-replica');
    expect(await adapter.strings.incrBy('n', 2)).toBe(2);
    expect(spy(writer, 'incrby')).toHaveBeenCalledWith('n', 2);
    expect(adapter.client).toBe(writer);
    expect(adapter.readOnlyClient).toBe(reader);
  });

  it('registers its scripts on every distinct client once', () => {
    const writer = fake();
    const reader = fake();

    adapterOver(writer, reader);
    adapterOver(writer);

    expect(spy(reader, 'defineCommand')).toHaveBeenCalledTimes(3);
    expect(spy(writer, 'defineCommand')).toHaveBeenCalledTimes(6);
  });
});

describe('RedisAdapter error mapping', () => {
  it('maps driver errors to cache errors and keeps the cause', async () => {
    const original = replyError('WRONGTYPE Operation against a key holding the wrong kind of value');
    const adapter = adapterOver(
      fake({
        get: async () => {
          throw original;
        },
      }),
    );

    const caught = await adapter.strings.get('k').catch((error: unknown) => error);

    expect(caught).toBeInstanceOf(CacheWrongTypeError);
    expect((caught as CacheError).cause).toBe(original);
  });

  it('maps a dropped connection', async () => {
    const adapter = adapterOver(
      fake({
        get: async () => {
          throw new Error('Connection is closed.');
        },
      }),
    );

    await expect(adapter.strings.get('k')).rejects.toBeInstanceOf(CacheUnavailableError);
  });
});

describe('RedisAdapter health and lifecycle', () => {
  it('reports up with latency and mode', async () => {
    const adapter = adapterOver(fake({ ping: async () => 'PONG' }));

    const health = await adapter.check('cache');

    expect(health['cache']).toMatchObject({ status: 'up', mode: 'STANDALONE' });
    expect(health['cache']?.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('reports down with a safe message and code instead of throwing', async () => {
    const adapter = adapterOver(
      fake({
        ping: async () => {
          throw Object.assign(new Error('connect ECONNREFUSED 10.1.2.3:6379'), { code: 'ECONNREFUSED' });
        },
      }),
    );

    const health = await adapter.check();

    expect(health['redis']).toEqual({
      status: 'down',
      mode: 'STANDALONE',
      message: 'Cache unavailable',
      code: 'CACHE_UNAVAILABLE',
    });
  });

  it('connects lazily created clients on module init unless LAZY_CONNECT is set', async () => {
    const waiting = fake();
    Object.assign(waiting, { status: 'wait' });
    await adapterOver(waiting).onModuleInit();
    expect(spy(waiting, 'connect')).toHaveBeenCalledTimes(1);

    const lazy = fake();
    Object.assign(lazy, { status: 'wait' });
    const config = new RedisConfigSection();
    config.LAZY_CONNECT = true;
    await adapterOver(lazy, lazy, config).onModuleInit();
    expect(spy(lazy, 'connect')).not.toHaveBeenCalled();
  });

  it('maps a failed startup connection', async () => {
    const waiting = fake({
      connect: async () => {
        throw new AggregateError([Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })]);
      },
    });
    Object.assign(waiting, { status: 'wait' });

    await expect(adapterOver(waiting).onModuleInit()).rejects.toBeInstanceOf(CacheUnavailableError);
  });

  it('quits every client once and falls back to disconnect', async () => {
    const writer = fake();
    const reader = fake({
      quit: async () => {
        throw new Error('already closing');
      },
    });
    const adapter = adapterOver(writer, reader);

    await adapter.onApplicationShutdown();

    expect(spy(writer, 'quit')).toHaveBeenCalledTimes(1);
    expect(spy(reader, 'quit')).toHaveBeenCalledTimes(1);
    expect(spy(reader, 'disconnect')).toHaveBeenCalledTimes(1);
  });

  it('does not touch clients that already ended', async () => {
    const writer = fake();
    Object.assign(writer, { status: 'end' });

    await adapterOver(writer).close();

    expect(spy(writer, 'quit')).not.toHaveBeenCalled();
  });
});

describe('RedisAdapter in cluster mode', () => {
  it('merges KEYS across masters and flushes every master', async () => {
    const nodes = [
      fake({ keys: async () => ['a'], flushdb: async () => 'OK' }),
      fake({ keys: async () => ['b'], flushdb: async () => 'OK' }),
    ];
    const adapter = clusterAdapter(fakeCluster(nodes));

    expect(await adapter.keys.keys('*')).toEqual(['a', 'b']);
    expect(await adapter.flushDb(true)).toBe(true);
    expect(spy(nodes[0] as object, 'flushdb')).toHaveBeenCalledWith('ASYNC');
  });
});

describe('RedisAdapter startup failures', () => {
  it('reports the server reply behind a generic closed connection', async () => {
    const listeners: ((error: Error) => void)[] = [];
    const waiting = fake({
      connect: async () => {
        for (const listener of listeners) listener(replyError('WRONGPASS invalid username-password pair'));
        throw new Error('Connection is closed.');
      },
    });
    Object.assign(waiting, { status: 'wait', on: (event: string, listener: (error: Error) => void) => event === 'error' && listeners.push(listener) });
    const adapter = adapterOver(waiting);

    const caught = await adapter.connect().catch((error: unknown) => error);

    expect(caught).toBeInstanceOf(CacheAuthenticationError);
  });
});
