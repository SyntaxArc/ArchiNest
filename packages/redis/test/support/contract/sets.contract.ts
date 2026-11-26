import { beforeEach, describe, expect, it } from 'vitest';
import type { RedisPort } from '../../../src/index.js';
import { collect } from '../eventually.js';

export function describeSetsContract(current: () => RedisPort): void {
  describe('sets', () => {
    let redis: RedisPort;

    beforeEach(() => {
      redis = current();
    });

    it('adds, tests and removes members', async () => {
      expect(await redis.sets.sadd('s', 'a', 'b', 'a')).toBe(2);
      expect(await redis.sets.scard('s')).toBe(2);
      expect(await redis.sets.sismember('s', 'a')).toBe(true);
      expect(await redis.sets.sismember('s', 'q')).toBe(false);
      expect(await redis.sets.smembers('s')).toEqual(new Set(['a', 'b']));
      expect(await redis.sets.srem('s', 'a', 'q')).toBe(1);
      expect(await redis.sets.srem('s', 'b')).toBe(1);
      expect(await redis.keys.exists('s')).toBe(0);
      expect(await redis.sets.smembers('s')).toEqual(new Set());
    });

    it('pops members and unions sets', async () => {
      await redis.sets.sadd('s1', 'a', 'b');
      await redis.sets.sadd('s2', 'b', 'c');
      expect(await redis.sets.sunion('s1', 's2')).toEqual(new Set(['a', 'b', 'c']));
      const one = await redis.sets.spop('s1');
      expect(['a', 'b']).toContain(one);
      const rest = await redis.sets.spop('s1', 5);
      expect(rest).toHaveLength(1);
      expect(await redis.sets.spop('s1')).toBeNull();
    });

    it('scans members', async () => {
      const members = Array.from({ length: 30 }, (_, index) => `m${String(index).padStart(2, '0')}`);
      await redis.sets.sadd('big', ...members);
      expect(await collect(redis.sets.sscanIter('big', { count: 8 }))).toEqual(members);
      expect(await collect(redis.sets.sscanIter('big', { match: 'm0*' }))).toEqual(members.slice(0, 10));
      const page = await redis.sets.sscan('big', '0', { count: 10 });
      expect(page.items.length).toBeGreaterThan(0);
    });
  });
}
