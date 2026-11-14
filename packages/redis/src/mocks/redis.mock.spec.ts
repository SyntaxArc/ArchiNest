import { describe, expect, it } from 'vitest';
import { RedisConfigSection, RedisMode } from '../config/redis.section.js';
import { CacheError, CacheWrongTypeError } from '../errors/cache.errors.js';
import { keySlot } from '../internal/key-slot.js';
import { RedisMock } from './redis.mock.js';

describe('RedisMock clock', () => {
  it('expires keys when the clock is advanced', async () => {
    const mock = new RedisMock();
    await mock.set('k', 'v', { ex: 10 });

    mock.advanceTime(9_000);
    expect(await mock.get('k')).toBe('v');
    expect(await mock.ttl('k')).toBe(1);
    mock.advanceTime(1_000);

    expect(await mock.get('k')).toBeNull();
    expect(mock.size).toBe(0);
  });

  it('uses an injected time source', async () => {
    let now = 1_000_000;
    const mock = new RedisMock({ now: () => now });
    await mock.set('k', 'v', { px: 500 });

    now += 499;
    expect(await mock.pttl('k')).toBe(1);
    now += 1;
    expect(await mock.exists('k')).toBe(0);
  });

  it('honours absolute expiry options', async () => {
    const now = 2_000_000;
    const mock = new RedisMock({ now: () => now });

    await mock.set('a', '1', { pxat: now + 5_000 });
    await mock.set('b', '1', { exat: Math.floor((now + 7_000) / 1000) });

    expect(await mock.pttl('a')).toBe(5_000);
    expect(await mock.pttl('b')).toBe(7_000);
  });

  it('deletes a key when expire is called with a non positive ttl', async () => {
    const mock = new RedisMock();
    await mock.set('k', 'v');

    expect(await mock.pexpire('k', 0)).toBe(true);
    expect(await mock.exists('k')).toBe(0);
  });

  it('keeps the ttl while a counter grows', async () => {
    const mock = new RedisMock();
    await mock.set('c', '1', { ex: 100 });

    await mock.incrBy('c');

    expect(await mock.ttl('c')).toBe(100);
  });

  it('expires the window of increx on schedule', async () => {
    const mock = new RedisMock();
    await mock.increx('w', { px: 1_000, enx: true, uBound: 1 });
    expect(await mock.increx('w', { px: 1_000, enx: true, uBound: 1 })).toEqual([1, 0]);

    mock.advanceTime(1_001);

    expect(await mock.increx('w', { px: 1_000, enx: true, uBound: 1 })).toEqual([1, 1]);
  });
});

describe('RedisMock errors', () => {
  it('raises the same typed errors as the adapter', async () => {
    const mock = new RedisMock();
    await mock.set('s', 'v');

    await expect(mock.sadd('s', 'a')).rejects.toBeInstanceOf(CacheWrongTypeError);
    await expect(mock.zadd('s', { a: 1 })).rejects.toBeInstanceOf(CacheWrongTypeError);
    await expect(mock.rpush('s', 'a')).rejects.toBeInstanceOf(CacheWrongTypeError);
    await expect(mock.hincrBy('s', 'f')).rejects.toBeInstanceOf(CacheWrongTypeError);
    await expect(mock.set('x', 'v', { ex: 0 })).rejects.toBeInstanceOf(CacheError);
    await mock.set('text', 'abc');
    await expect(mock.incrByFloat('text', 1)).rejects.toBeInstanceOf(CacheError);
    await expect(mock.increx('text')).rejects.toBeInstanceOf(CacheError);
    await expect(mock.lset('nokey', 0, 'x')).rejects.toBeInstanceOf(CacheError);
  });

  it('returns null from mget for keys of another type', async () => {
    const mock = new RedisMock();
    await mock.rpush('l', 'a');
    await mock.set('s', 'v');

    expect(await mock.mget('l', 's')).toEqual([null, 'v']);
  });

  it('isolates a throwing subscriber handler', async () => {
    const mock = new RedisMock();
    const received: string[] = [];
    await mock.subscribe('c', () => {
      throw new Error('handler failed');
    });
    await mock.subscribe('c', (message) => received.push(message));

    expect(await mock.publish('c', 'hi')).toBe(2);
    expect(received).toEqual(['hi']);
  });
});

describe('RedisMock cluster mode', () => {
  function clustered(): RedisMock {
    const config = new RedisConfigSection();
    config.MODE = RedisMode.Cluster;
    config.CLUSTER_NODES = ['127.0.0.1:7000'];
    return new RedisMock({ config });
  }

  it('serves fake cluster metadata', async () => {
    const mock = clustered();

    expect((await mock.clusterInfo())?.['cluster_state']).toBe('ok');
    expect(await mock.clusterNodes()).toHaveLength(1);
    expect((await mock.clusterSlots())?.[0]).toMatchObject({ start: 0, end: 16383 });
    expect(await mock.clusterKeySlot('foo')).toBe(12182);
  });

  it('counts and lists keys per slot', async () => {
    const mock = clustered();
    await mock.mset({ '{t}a': '1', '{t}b': '2', other: '3' });
    const slot = keySlot('{t}a');

    expect(await mock.clusterCountKeysInSlot(slot)).toBe(2);
    expect((await mock.clusterGetKeysInSlot(slot, 1))?.length).toBe(1);
    expect((await mock.clusterGetKeysInSlot(slot, 10))?.sort()).toEqual(['{t}a', '{t}b']);
  });
});

describe('RedisMock misc', () => {
  it('exposes its config and a healthy check', async () => {
    const config = new RedisConfigSection();
    config.HOST = 'somewhere';
    const mock = new RedisMock({ config });

    expect(mock.config.HOST).toBe('somewhere');
    expect(await mock.check()).toEqual({ redis: { status: 'up', mode: 'STANDALONE', latencyMs: 0 } });
  });

  it('collects pipeline failures after running every command', async () => {
    const mock = new RedisMock();
    await mock.set('s', 'v');

    await expect(mock.getPipeline().set('a', '1').lpush('s', 'x').set('b', '2').exec()).rejects.toBeInstanceOf(CacheWrongTypeError);
    expect(await mock.get('b')).toBe('2');
  });

  it('stores binary safe text values', async () => {
    const mock = new RedisMock();

    await mock.set('k', 'héllo wörld 日本');

    expect(await mock.get('k')).toBe('héllo wörld 日本');
  });

  it('clears subscriptions on close', async () => {
    const mock = new RedisMock();
    const seen: string[] = [];
    await mock.subscribe('c', (message) => seen.push(message));

    await mock.close();
    await mock.publish('c', 'late');

    expect(seen).toEqual([]);
  });
});
