import { CacheError, RedisConfigSection, RedisMode } from '@archinest/core';
import { describe, expect, it } from 'vitest';
import { RedisMock } from './redis.mock.js';

describe('RedisMock advanced commands', () => {
  it('writes arrays from an index and reads them back', async () => {
    const redis = new RedisMock();
    expect(await redis.arrays.arset('array', 0, 'a', 'b', 'c')).toBe(3);
    expect(await redis.arrays.arlen('array')).toBe(3);
    expect(await redis.arrays.ardel('array', 1, 9)).toBe(1);
    expect(await redis.arrays.arget('array', 1)).toBeNull();
    expect(await redis.arrays.arget('array', 2)).toBe('c');
  });

  it('keeps the last values of a ring', async () => {
    const redis = new RedisMock();
    await redis.arrays.arring('ring', 2, 'first', 'second', 'third');
    expect(await redis.arrays.arget('ring', 0)).toBe('third');
    expect(await redis.arrays.arget('ring', 1)).toBe('second');
  });

  it('delivers shard messages only to shard subscribers', async () => {
    const redis = new RedisMock();
    const shard: string[] = [];
    const plain: string[] = [];
    const first = await redis.pubsub.ssubscribe('channel', (message) => shard.push(message));
    const second = await redis.pubsub.subscribe('channel', (message) => plain.push(message));
    expect(await redis.pubsub.spublish('channel', 'sharded')).toBe(1);
    await new Promise((resolve) => setImmediate(resolve));
    expect(shard).toEqual(['sharded']);
    expect(plain).toEqual([]);
    await first.unsubscribe();
    await second.unsubscribe();
    expect(await redis.pubsub.spublish('channel', 'later')).toBe(0);
  });

  it('refuses node backups', async () => {
    const config = new RedisConfigSection();
    config.MODE = RedisMode.Cluster;
    await expect(new RedisMock({ config }).backupStart()).rejects.toThrow(CacheError);
  });
});
