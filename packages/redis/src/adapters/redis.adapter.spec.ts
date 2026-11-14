import { Cluster } from 'ioredis';
import type { Redis } from 'ioredis';
import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { RedisConfigSection, RedisMode } from '../config/redis.section.js';
import {
  CacheAuthenticationError,
  CacheError,
  CacheUnavailableError,
  CacheWrongTypeError,
} from '../errors/cache.errors.js';
import { keySlot } from '../internal/key-slot.js';
import { RedisAdapter } from './redis.adapter.js';

type Handler = (...args: any[]) => unknown;

function spy(client: object, name: string): Mock {
  return (client as unknown as Record<string, Mock>)[name] as Mock;
}

function fake(overrides: Record<string, Handler> = {}): Redis {
  const base: Record<string, unknown> = {
    status: 'ready',
    on: vi.fn(),
    defineCommand: vi.fn(),
    quit: vi.fn(async () => 'OK'),
    disconnect: vi.fn(),
    connect: vi.fn(async () => undefined),
    call: vi.fn(async () => 'OK'),
  };
  return Object.assign(base, Object.fromEntries(Object.entries(overrides).map(([name, handler]) => [name, vi.fn(handler)]))) as unknown as Redis;
}

function adapterOver(writer: Redis, reader: Redis = writer, config = new RedisConfigSection()): RedisAdapter {
  return new RedisAdapter(config, { writer, reader });
}

function replyError(message: string): Error {
  return Object.assign(new Error(message), { name: 'ReplyError' });
}

function fakeCluster(nodes: Redis[], overrides: Record<string, Handler> = {}): Cluster {
  const cluster = Object.create(Cluster.prototype) as Cluster;
  return Object.assign(cluster, fake({ nodes: () => nodes, ...overrides }), { nodes: () => nodes }) as unknown as Cluster;
}

function clusterAdapter(cluster: Cluster): RedisAdapter {
  const config = new RedisConfigSection();
  config.MODE = RedisMode.Cluster;
  return new RedisAdapter(config, { writer: cluster, reader: cluster });
}

describe('RedisAdapter command mapping', () => {
  it('sends SET options in redis order and reports success as a boolean', async () => {
    const writer = fake({ call: async () => 'OK' });
    const adapter = adapterOver(writer);

    expect(await adapter.set('k', 5, { ex: 10, nx: true })).toBe(true);
    expect(spy(writer, 'call')).toHaveBeenCalledWith('SET', 'k', '5', 'EX', 10, 'NX');
  });

  it('reports a failed NX as false', async () => {
    const adapter = adapterOver(fake({ call: async () => null }));

    expect(await adapter.set('k', 'v', { nx: true })).toBe(false);
  });

  it('reads through the reader and writes through the writer', async () => {
    const writer = fake({ set: async () => 'OK', incrby: async () => 2 });
    const reader = fake({ get: async () => 'from-replica' });
    const adapter = adapterOver(writer, reader);

    expect(await adapter.get('k')).toBe('from-replica');
    expect(await adapter.incrBy('n', 2)).toBe(2);
    expect(spy(writer, 'incrby')).toHaveBeenCalledWith('n', 2);
    expect(adapter.client).toBe(writer);
    expect(adapter.readOnlyClient).toBe(reader);
  });

  it('stringifies hash values and supports both hset shapes', async () => {
    const writer = fake({ hset: async () => 1 });
    const adapter = adapterOver(writer);

    await adapter.hset('h', 'f', 3);
    await adapter.hset('h', { a: 1, b: 'x' });

    expect(spy(writer, 'hset')).toHaveBeenNthCalledWith(1, 'h', 'f', '3');
    expect(spy(writer, 'hset')).toHaveBeenNthCalledWith(2, 'h', { a: '1', b: 'x' });
  });

  it('builds ZADD flags and score member pairs', async () => {
    const writer = fake({ call: async () => 2 });
    const adapter = adapterOver(writer);

    expect(await adapter.zadd('z', { a: 1, b: 2.5 }, { nx: true, ch: true })).toBe(2);
    expect(spy(writer, 'call')).toHaveBeenCalledWith('ZADD', 'z', 'NX', 'CH', '1', 'a', '2.5', 'b');
    expect(await adapter.zadd('z', {})).toBe(0);
  });

  it('builds ZRANGE variants and parses scores', async () => {
    const reader = fake({ call: async () => ['a', '1', 'b', '2'] });
    const adapter = adapterOver(reader);

    const result = await adapter.zrange('z', 0, -1, { desc: true, withScores: true, offset: 1, count: 5 });

    expect(result).toEqual([
      { member: 'a', score: 1 },
      { member: 'b', score: 2 },
    ]);
    expect(spy(reader, 'call')).toHaveBeenCalledWith('ZRANGE', 'z', '0', '-1', 'REV', 'LIMIT', '1', '5', 'WITHSCORES');
    await adapter.zrangebyscore('z', '-inf', '(3', { offset: 0, count: 2 });
    expect(spy(reader, 'call')).toHaveBeenLastCalledWith('ZRANGE', 'z', '-inf', '(3', 'BYSCORE', 'LIMIT', '0', '2');
    await adapter.zrevrange('z', 0, 1);
    expect(spy(reader, 'call')).toHaveBeenLastCalledWith('ZRANGE', 'z', '0', '1', 'REV');
  });

  it('builds ZUNION with weights and aggregate', async () => {
    const reader = fake({ call: async () => [] });
    const adapter = adapterOver(reader);

    await adapter.zunion({ a: 2, b: 3 }, { aggregate: 'MAX', withScores: true });
    await adapter.zinter(['a', 'b']);

    expect(spy(reader, 'call')).toHaveBeenNthCalledWith(1, 'ZUNION', '2', 'a', 'b', 'WEIGHTS', '2', '3', 'AGGREGATE', 'MAX', 'WITHSCORES');
    expect(spy(reader, 'call')).toHaveBeenNthCalledWith(2, 'ZINTER', '2', 'a', 'b');
  });

  it('passes scan options', async () => {
    const reader = fake({ call: async () => ['17', ['a', 'b']] });
    const adapter = adapterOver(reader);

    expect(await adapter.scan('5', { match: 'x:*', count: 50, type: 'hash' })).toEqual({ cursor: '17', items: ['a', 'b'] });
    expect(spy(reader, 'call')).toHaveBeenCalledWith('SCAN', '5', 'MATCH', 'x:*', 'COUNT', '50', 'TYPE', 'hash');
  });

  it('runs scripts through the defined commands', async () => {
    const writer = fake({
      archinestIncrex: async () => ['3', '1'],
      archinestDeleteIfEquals: async () => 1,
      archinestPexpireIfEquals: async () => 0,
    });
    const adapter = adapterOver(writer);

    expect(await adapter.increx('k', { uBound: 3, px: 100, enx: true })).toEqual([3, 1]);
    expect(spy(writer, 'archinestIncrex')).toHaveBeenCalledWith('k', '1', '', '3', '0', 'PX', '100', '1');
    expect(await adapter.deleteIfEquals('k', 't')).toBe(true);
    expect(await adapter.pexpireIfEquals('k', 't', 50)).toBe(false);
    expect(spy(writer, 'archinestPexpireIfEquals')).toHaveBeenCalledWith('k', 't', '50');
  });

  it('registers its scripts on every distinct client once', () => {
    const writer = fake();
    const reader = fake();

    adapterOver(writer, reader);
    adapterOver(writer);

    expect(spy(reader, 'defineCommand')).toHaveBeenCalledTimes(3);
    expect(spy(writer, 'defineCommand')).toHaveBeenCalledTimes(6);
  });

  it('skips empty multi argument calls', async () => {
    const writer = fake();
    const adapter = adapterOver(writer);

    expect(await adapter.delete()).toBe(0);
    expect(await adapter.mget()).toEqual([]);
    expect(await adapter.sadd('s')).toBe(0);
    expect(await adapter.hdel('h')).toBe(0);
    expect(await adapter.mset({})).toBe(true);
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

    const caught = await adapter.get('k').catch((error: unknown) => error);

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

    await expect(adapter.get('k')).rejects.toBeInstanceOf(CacheUnavailableError);
  });

  it('maps failures inside scan iteration', async () => {
    const stream = {
      async *[Symbol.asyncIterator]() {
        yield ['a'];
        throw new Error('Connection is closed.');
      },
    };
    const adapter = adapterOver(fake({ scanStream: () => stream }));
    const seen: string[] = [];

    await expect(
      (async () => {
        for await (const key of adapter.scanIter()) seen.push(key);
      })(),
    ).rejects.toBeInstanceOf(CacheUnavailableError);
    expect(seen).toEqual(['a']);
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
  it('splits multi key commands per slot and keeps the order of mget', async () => {
    const keys = ['{a}1', '{b}1', '{a}2', '{b}2'];
    expect(keySlot('{a}1')).not.toBe(keySlot('{b}1'));
    const cluster = fakeCluster([], {
      mget: async (...group: string[]) => group.map((key) => `v:${key}`),
      del: async (...group: string[]) => group.length,
      exists: async (...group: string[]) => group.length,
    });
    const adapter = clusterAdapter(cluster);

    expect(await adapter.mget(...keys)).toEqual(['v:{a}1', 'v:{b}1', 'v:{a}2', 'v:{b}2']);
    expect(await adapter.delete(...keys)).toBe(4);
    expect(await adapter.exists(...keys)).toBe(4);
    expect(spy(cluster, 'del')).toHaveBeenCalledTimes(2);
    expect(spy(cluster, 'del')).toHaveBeenCalledWith('{a}1', '{a}2');
  });

  it('answers cluster admin calls through a master node', async () => {
    const node = fake({
      cluster: async (sub: string, ...rest: unknown[]) => {
        if (sub === 'INFO') return 'cluster_state:ok\r\ncluster_size:1\r\n';
        if (sub === 'NODES') return 'id1 127.0.0.1:7000@17000 myself,master - 0 0 1 connected 0-16383\n';
        if (sub === 'SLOTS') return [[0, 16383, ['127.0.0.1', 7000, 'id1']]];
        if (sub === 'COUNTKEYSINSLOT') return rest[0] === 5 ? 2 : 0;
        return ['k1', 'k2', 'k3'].slice(0, Number(rest[1]));
      },
    });
    const adapter = clusterAdapter(fakeCluster([node]));

    expect(await adapter.clusterInfo()).toEqual({ cluster_state: 'ok', cluster_size: '1' });
    expect((await adapter.clusterNodes())?.[0]?.slots).toEqual([[0, 16383]]);
    expect((await adapter.clusterSlots())?.[0]?.nodes).toEqual([{ host: '127.0.0.1', port: 7000 }]);
    expect(await adapter.clusterKeySlot('foo')).toBe(12182);
    expect(await adapter.clusterCountKeysInSlot(5)).toBe(2);
    expect(await adapter.clusterGetKeysInSlot(5, 2)).toEqual(['k1', 'k2']);
  });

  it('rejects single step scan and iterates every master for scanIter', async () => {
    const stream = (keys: string[]) => ({
      async *[Symbol.asyncIterator]() {
        yield keys;
      },
    });
    const nodes = [fake({ scanStream: () => stream(['a']) }), fake({ scanStream: () => stream(['b', 'c']) })];
    const adapter = clusterAdapter(fakeCluster(nodes));
    const seen: string[] = [];

    await expect(adapter.scan()).rejects.toBeInstanceOf(CacheError);
    for await (const key of adapter.scanIter()) seen.push(key);

    expect(seen).toEqual(['a', 'b', 'c']);
  });

  it('merges KEYS across masters and flushes every master', async () => {
    const nodes = [
      fake({ keys: async () => ['a'], flushdb: async () => 'OK' }),
      fake({ keys: async () => ['b'], flushdb: async () => 'OK' }),
    ];
    const adapter = clusterAdapter(fakeCluster(nodes));

    expect(await adapter.keys('*')).toEqual(['a', 'b']);
    expect(await adapter.flushDb(true)).toBe(true);
    expect(spy(nodes[0] as object, 'flushdb')).toHaveBeenCalledWith('ASYNC');
  });

  it('returns null cluster data outside cluster mode', async () => {
    const adapter = adapterOver(fake());

    expect(await adapter.clusterInfo()).toBeNull();
    expect(await adapter.clusterKeySlot('k')).toBeNull();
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
