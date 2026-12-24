import { beforeEach, describe, expect, it } from 'vitest';
import { CacheError } from '@archinest/core';
import { RedisWatchError } from '../../../src/index.js';
import type { RedisPort } from '../../../src/index.js';

export function describeConnectionContract(current: () => RedisPort): void {
  describe('pipelines and admin', () => {
    let redis: RedisPort;

    beforeEach(() => {
      redis = current();
    });

    it('runs queued commands in a transaction', async () => {
      const results = await redis
        .getPipeline()
        .set('p1', 'v')
        .get('p1')
        .incrBy('cnt', 3)
        .hset('ph', { a: 1 })
        .hget('ph', 'a')
        .sadd('ps', 'x', 'y')
        .rpush('pl', 'a')
        .lpush('pl', 'b')
        .zadd('pz', { m: 2 })
        .expire('p1', 100)
        .exec();
      expect(results).toEqual([true, 'v', 3, 1, '1', 2, 1, 2, 1, true]);
      expect(await redis.keys.ttl('p1')).toBeGreaterThan(90);
    });

    it('runs commands without a transaction', async () => {
      await redis.strings.set('x', '1');
      const results = await redis.getPipeline(false).delete('x').srem('s', 'a').zrem('z', 'a').hdel('h', 'f').exec();
      expect(results).toEqual([1, 0, 0, 0]);
    });

    it('raises a mapped error when a queued command fails', async () => {
      await redis.strings.set('str', 'v');
      await expect(redis.getPipeline().incrBy('str').exec()).rejects.toBeInstanceOf(CacheError);
    });

    it('queues the commands of the resource ports and settles each one', async () => {
      const pipeline = redis.getPipeline();
      const added = pipeline.sets.sadd('rs', 'a', 'b');
      const moved = pipeline.sortedSets.zadd('rz', { m: 1 });
      expect(await pipeline.exec()).toEqual([2, 1]);
      expect([await added, await moved]).toEqual([2, 1]);
    });

    it('runs a transaction when the watched key is unchanged', async () => {
      await redis.strings.set('w1', '1');
      const results = await redis.watch('w1', async (watched) => {
        const value = Number(await watched.strings.get('w1'));
        return await watched.multi().set('w1', value + 1).exec();
      });
      expect(results).toEqual([true]);
      expect(await redis.strings.get('w1')).toBe('2');
    });

    it('drops a transaction when the watched key changed', async () => {
      await redis.strings.set('w2', '1');
      const attempt = redis.watch(['w2'], async (watched) => {
        await redis.strings.set('w2', '5');
        return await watched.multi().set('w2', '2').exec();
      });
      await expect(attempt).rejects.toBeInstanceOf(RedisWatchError);
      expect(await redis.strings.get('w2')).toBe('5');
    });

    it('answers ping and the health check', async () => {
      expect(await redis.ping()).toBe(true);
      const health = await redis.check('cache');
      expect(health['cache']?.status).toBe('up');
    });

    it('reads and writes config', async () => {
      expect(await redis.configSet('maxmemory-policy', 'noeviction')).toBe(true);
      expect(await redis.configGet('maxmemory-policy')).toEqual({ 'maxmemory-policy': 'noeviction' });
    });

    it('flushes the database', async () => {
      await redis.strings.set('a', '1');
      expect(await redis.flushDb()).toBe(true);
      expect(await redis.keys.exists('a')).toBe(0);
    });
  });
}
