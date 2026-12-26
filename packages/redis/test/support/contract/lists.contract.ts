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
      expect(await redis.rpush('l', 'a', 'b', 'c')).toBe(3);
      expect(await redis.lpush('l', 'z', 'y')).toBe(5);
      expect(await redis.lrange('l', 0, -1)).toEqual(['y', 'z', 'a', 'b', 'c']);
      expect(await redis.lrange('l', 1, 2)).toEqual(['z', 'a']);
      expect(await redis.lrange('l', 10, 20)).toEqual([]);
      expect(await redis.llen('l')).toBe(5);
      expect(await redis.lpop('l')).toBe('y');
      expect(await redis.rpop('l')).toBe('c');
      expect(await redis.lpop('l', 2)).toEqual(['z', 'a']);
      expect(await redis.rpop('l', 5)).toEqual(['b']);
      expect(await redis.exists('l')).toBe(0);
      expect(await redis.lpop('l')).toBeNull();
      expect(await redis.rpop('l', 2)).toBeNull();
    });

    it('removes and sets elements', async () => {
      await redis.rpush('l', 'a', 'b', 'a', 'c', 'a');
      expect(await redis.lrem('l', 2, 'a')).toBe(2);
      expect(await redis.lrange('l', 0, -1)).toEqual(['b', 'c', 'a']);
      expect(await redis.lrem('l', -1, 'a')).toBe(1);
      expect(await redis.lset('l', 0, 'B')).toBe(true);
      expect(await redis.lrange('l', 0, -1)).toEqual(['B', 'c']);
      await expect(redis.lset('l', 9, 'x')).rejects.toBeInstanceOf(CacheError);
      expect(await redis.lrem('l', 0, 'B')).toBe(1);
    });
  });
}
