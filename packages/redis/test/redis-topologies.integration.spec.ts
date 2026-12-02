import 'reflect-metadata';
import { RedisConfigSection, RedisMode } from '@archinest/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DistributedLock, RateLimiter, RedisAdapter, keySlot } from '../src/index.js';
import { redisCluster, redisSentinel } from '../../../test-support/index.js';
import { sleep } from './support/eventually.js';

const cluster = await redisCluster();
const sentinelServer = await redisSentinel();
const clusterNodes = cluster?.value;
const sentinel = sentinelServer?.value;

afterAll(async () => {
  await cluster?.stop();
  await sentinelServer?.stop();
});

describe.skipIf(clusterNodes === undefined)('RedisAdapter in cluster mode', () => {
  const holder: { redis?: RedisAdapter } = {};

  beforeAll(async () => {
    const config = new RedisConfigSection();
    config.MODE = RedisMode.Cluster;
    config.CLUSTER_NODES = (clusterNodes as string).split(',');
    holder.redis = new RedisAdapter(config);
    await holder.redis.connect();
    await holder.redis.flushDb();
  });

  afterAll(async () => {
    await holder.redis?.close();
  });

  it('reads and writes keys that live in different slots', async () => {
    const redis = holder.redis as RedisAdapter;
    const keys = ['alpha', 'beta', 'gamma', 'delta', 'epsilon'];
    expect(new Set(keys.map(keySlot)).size).toBeGreaterThan(1);

    expect(await redis.strings.mset(Object.fromEntries(keys.map((key, index) => [key, String(index)])))).toBe(true);
    expect(await redis.strings.mget(...keys, 'missing')).toEqual(['0', '1', '2', '3', '4', null]);
    expect(await redis.keys.exists(...keys)).toBe(5);
    expect(await redis.keys.delete(...keys.slice(0, 3))).toBe(3);
    expect(await redis.keys.unlink(...keys.slice(3))).toBe(2);
  });

  it('scans and lists keys across masters', async () => {
    const redis = holder.redis as RedisAdapter;
    await redis.strings.mset({ 'c:1': 'a', 'c:2': 'b', 'c:3': 'c' });
    const seen: string[] = [];

    for await (const key of redis.keys.scanIter({ match: 'c:*' })) seen.push(key);

    expect(seen.sort()).toEqual(['c:1', 'c:2', 'c:3']);
    expect((await redis.keys.keys('c:*')).sort()).toEqual(['c:1', 'c:2', 'c:3']);
    await expect(redis.keys.scan()).rejects.toMatchObject({ code: 'CACHE_ERROR' });
  });

  it('exposes cluster introspection', async () => {
    const redis = holder.redis as RedisAdapter;
    await redis.strings.set('{tag}one', '1');
    await redis.strings.set('{tag}two', '2');
    const slot = keySlot('{tag}one');

    expect((await redis.cluster.clusterInfo())?.['cluster_state']).toBe('ok');
    expect((await redis.cluster.clusterNodes())?.[0]?.slots).toEqual([[0, 16383]]);
    expect((await redis.cluster.clusterSlots())?.[0]).toMatchObject({ start: 0, end: 16383 });
    expect(await redis.cluster.clusterKeySlot('{tag}one')).toBe(slot);
    expect(await redis.cluster.clusterCountKeysInSlot(slot)).toBe(2);
    expect((await redis.cluster.clusterGetKeysInSlot(slot, 10))?.sort()).toEqual(['{tag}one', '{tag}two']);
  });

  it('supports transactions on keys sharing a slot, scripts, locks and rate limits', async () => {
    const redis = holder.redis as RedisAdapter;

    const results = await redis.getPipeline().set('{p}a', '1').incrBy('{p}b', 2).get('{p}a').exec();
    expect(results).toEqual([true, 2, '1']);
    expect(await redis.strings.increx('{p}c', { uBound: 1 })).toEqual([1, 1]);

    const lock = new DistributedLock(redis);
    const handle = await lock.acquire('cluster-lock');
    expect(await lock.tryAcquire('cluster-lock')).toBeNull();
    expect(await handle.release()).toBe(true);

    const limiter = new RateLimiter(redis);
    const window = { limit: 1, windowMs: 5_000 };
    expect((await limiter.consume('c', window)).allowed).toBe(true);
    expect((await limiter.consume('c', window)).allowed).toBe(false);
  });

  it('carries pub/sub through the cluster', async () => {
    const redis = holder.redis as RedisAdapter;
    const received: string[] = [];
    const subscription = await redis.pubsub.subscribe('cluster-events', (message) => received.push(message));

    await redis.pubsub.publish('cluster-events', 'hello');
    await sleep(150);

    expect(received).toEqual(['hello']);
    await subscription.unsubscribe();
  });

  it('reports health with the mode', async () => {
    expect(await (holder.redis as RedisAdapter).check()).toMatchObject({ redis: { status: 'up', mode: 'CLUSTER' } });
  });
});

describe.skipIf(sentinel === undefined)('RedisAdapter in sentinel mode', () => {
  const holder: { redis?: RedisAdapter } = {};

  beforeAll(async () => {
    const config = new RedisConfigSection();
    config.MODE = RedisMode.Sentinel;
    config.SENTINEL_NODES = [sentinel as string];
    config.SENTINEL_SERVICE_NAME = 'mymaster';
    holder.redis = new RedisAdapter(config);
    await holder.redis.connect();
  });

  afterAll(async () => {
    await holder.redis?.close();
  });

  it('writes through the master and reads through a separate replica client', async () => {
    const redis = holder.redis as RedisAdapter;
    expect(redis.client).not.toBe(redis.readOnlyClient);

    await redis.strings.set('sentinel-key', 'value');
    await sleep(100);

    expect(await redis.strings.get('sentinel-key')).toBe('value');
    expect(await redis.ping()).toBe(true);
    expect(await redis.check()).toMatchObject({ redis: { status: 'up', mode: 'SENTINEL' } });
  });
});
