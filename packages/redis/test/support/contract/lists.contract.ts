import { beforeEach, describe, expect, it } from 'vitest';
import { CacheError } from '@archinest/core';
import type { RedisPort } from '../../../src/index.js';

export function describeListsContract(current: () => RedisPort): void {
  describe('lists', () => {
    let redis: RedisPort;

    beforeEach(() => {
      redis = current();
    });

    it('pushes, pops and ranges', async () => {
      expect(await redis.lists.rpush('l', 'a', 'b', 'c')).toBe(3);
      expect(await redis.lists.lpush('l', 'z', 'y')).toBe(5);
      expect(await redis.lists.lrange('l', 0, -1)).toEqual(['y', 'z', 'a', 'b', 'c']);
      expect(await redis.lists.lrange('l', 1, 2)).toEqual(['z', 'a']);
      expect(await redis.lists.lrange('l', 10, 20)).toEqual([]);
      expect(await redis.lists.llen('l')).toBe(5);
      expect(await redis.lists.lpop('l')).toBe('y');
      expect(await redis.lists.rpop('l')).toBe('c');
      expect(await redis.lists.lpop('l', 2)).toEqual(['z', 'a']);
      expect(await redis.lists.rpop('l', 5)).toEqual(['b']);
      expect(await redis.keys.exists('l')).toBe(0);
      expect(await redis.lists.lpop('l')).toBeNull();
      expect(await redis.lists.rpop('l', 2)).toBeNull();
    });

    it('removes and sets elements', async () => {
      await redis.lists.rpush('l', 'a', 'b', 'a', 'c', 'a');
      expect(await redis.lists.lrem('l', 2, 'a')).toBe(2);
      expect(await redis.lists.lrange('l', 0, -1)).toEqual(['b', 'c', 'a']);
      expect(await redis.lists.lrem('l', -1, 'a')).toBe(1);
      expect(await redis.lists.lset('l', 0, 'B')).toBe(true);
      expect(await redis.lists.lrange('l', 0, -1)).toEqual(['B', 'c']);
      await expect(redis.lists.lset('l', 9, 'x')).rejects.toBeInstanceOf(CacheError);
      expect(await redis.lists.lrem('l', 0, 'B')).toBe(1);
    });
  });
}
