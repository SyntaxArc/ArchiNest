import { beforeEach, describe, expect, it } from 'vitest';
import type { RedisPort } from '../../../src/index.js';

export function describeSortedSetsContract(current: () => RedisPort): void {
  describe('sorted sets', () => {
    let redis: RedisPort;

    beforeEach(async () => {
      redis = current();
      await redis.sortedSets.zadd('z', { a: 1, b: 2, c: 3, d: 4 });
    });

    it('adds with options', async () => {
      expect(await redis.sortedSets.zadd('z', { a: 10, e: 5 }, { nx: true })).toBe(1);
      expect(await redis.sortedSets.zscore('z', 'a')).toBe(1);
      expect(await redis.sortedSets.zadd('z', { a: 10, zz: 1 }, { xx: true })).toBe(0);
      expect(await redis.sortedSets.zadd('z', { a: 11 }, { xx: true, ch: true })).toBe(1);
      expect(await redis.sortedSets.zadd('z', { a: 5 }, { gt: true, ch: true })).toBe(0);
      expect(await redis.sortedSets.zadd('z', { a: 5 }, { lt: true, ch: true })).toBe(1);
      expect(await redis.sortedSets.zscore('z', 'a')).toBe(5);
      expect(await redis.sortedSets.zscore('z', 'missing')).toBeNull();
    });

    it('counts, ranks and increments', async () => {
      expect(await redis.sortedSets.zcard('z')).toBe(4);
      expect(await redis.sortedSets.zcount('z', 2, 3)).toBe(2);
      expect(await redis.sortedSets.zcount('z', '(2', '+inf')).toBe(2);
      expect(await redis.sortedSets.zrank('z', 'c')).toBe(2);
      expect(await redis.sortedSets.zrank('z', 'nope')).toBeNull();
      expect(await redis.sortedSets.zincrby('z', 2.5, 'a')).toBe(3.5);
      expect(await redis.sortedSets.zrank('z', 'a')).toBe(2);
    });

    it('ranges by index', async () => {
      expect(await redis.sortedSets.zrange('z', 0, -1)).toEqual(['a', 'b', 'c', 'd']);
      expect(await redis.sortedSets.zrange('z', 1, 2)).toEqual(['b', 'c']);
      expect(await redis.sortedSets.zrange('z', 0, 1, { withScores: true })).toEqual([
        { member: 'a', score: 1 },
        { member: 'b', score: 2 },
      ]);
      expect(await redis.sortedSets.zrange('z', 0, 1, { desc: true })).toEqual(['d', 'c']);
      expect(await redis.sortedSets.zrevrange('z', 0, 1)).toEqual(['d', 'c']);
      expect(await redis.sortedSets.zrevrange('z', 0, 0, { withScores: true })).toEqual([{ member: 'd', score: 4 }]);
      expect(await redis.sortedSets.zrange('z', 10, 20)).toEqual([]);
    });

    it('ranges by score and lexicographically', async () => {
      expect(await redis.sortedSets.zrangebyscore('z', 2, 3)).toEqual(['b', 'c']);
      expect(await redis.sortedSets.zrangebyscore('z', '-inf', '(3')).toEqual(['a', 'b']);
      expect(await redis.sortedSets.zrangebyscore('z', 1, 4, { offset: 1, count: 2, withScores: true })).toEqual([
        { member: 'b', score: 2 },
        { member: 'c', score: 3 },
      ]);
      expect(await redis.sortedSets.zrange('z', 4, 2, { byScore: true, desc: true })).toEqual(['d', 'c', 'b']);
      await redis.sortedSets.zadd('lex', { a: 0, b: 0, c: 0, d: 0 });
      expect(await redis.sortedSets.zrange('lex', '[b', '(d', { byLex: true })).toEqual(['b', 'c']);
      expect(await redis.sortedSets.zrange('lex', '-', '+', { byLex: true, offset: 0, count: 2 })).toEqual(['a', 'b']);
    });

    it('pops the extremes', async () => {
      expect(await redis.sortedSets.zpopmin('z')).toEqual([{ member: 'a', score: 1 }]);
      expect(await redis.sortedSets.zpopmax('z', 2)).toEqual([
        { member: 'd', score: 4 },
        { member: 'c', score: 3 },
      ]);
      expect(await redis.sortedSets.zpopmin('empty')).toEqual([]);
      expect(await redis.sortedSets.zrem('z', 'b', 'q')).toBe(1);
      expect(await redis.keys.exists('z')).toBe(0);
    });

    it('unions and intersects', async () => {
      await redis.sortedSets.zadd('z2', { b: 10, c: 20, x: 1 });
      expect(await redis.sortedSets.zunion(['z', 'z2'])).toEqual(['a', 'x', 'd', 'b', 'c']);
      expect(await redis.sortedSets.zunion(['z', 'z2'], { withScores: true, aggregate: 'MAX' })).toEqual([
        { member: 'a', score: 1 },
        { member: 'x', score: 1 },
        { member: 'd', score: 4 },
        { member: 'b', score: 10 },
        { member: 'c', score: 20 },
      ]);
      expect(await redis.sortedSets.zinter(['z', 'z2'], { withScores: true })).toEqual([
        { member: 'b', score: 12 },
        { member: 'c', score: 23 },
      ]);
      expect(await redis.sortedSets.zinter({ z: 2, z2: 1 }, { withScores: true, aggregate: 'MIN' })).toEqual([
        { member: 'b', score: 4 },
        { member: 'c', score: 6 },
      ]);
    });
  });
}
