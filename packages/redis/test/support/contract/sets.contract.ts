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
      expect(await redis.sadd('s', 'a', 'b', 'a')).toBe(2);
      expect(await redis.scard('s')).toBe(2);
      expect(await redis.sismember('s', 'a')).toBe(true);
      expect(await redis.sismember('s', 'q')).toBe(false);
      expect(await redis.smembers('s')).toEqual(new Set(['a', 'b']));
      expect(await redis.srem('s', 'a', 'q')).toBe(1);
      expect(await redis.srem('s', 'b')).toBe(1);
      expect(await redis.exists('s')).toBe(0);
      expect(await redis.smembers('s')).toEqual(new Set());
    });

    it('pops members and unions sets', async () => {
      await redis.sadd('s1', 'a', 'b');
      await redis.sadd('s2', 'b', 'c');
      expect(await redis.sunion('s1', 's2')).toEqual(new Set(['a', 'b', 'c']));
      const one = await redis.spop('s1');
      expect(['a', 'b']).toContain(one);
      const rest = await redis.spop('s1', 5);
      expect(rest).toHaveLength(1);
      expect(await redis.spop('s1')).toBeNull();
    });

    it('scans members', async () => {
      const members = Array.from({ length: 30 }, (_, index) => `m${String(index).padStart(2, '0')}`);
      await redis.sadd('big', ...members);
      expect(await collect(redis.sscanIter('big', { count: 8 }))).toEqual(members);
      expect(await collect(redis.sscanIter('big', { match: 'm0*' }))).toEqual(members.slice(0, 10));
      const page = await redis.sscan('big', '0', { count: 10 });
      expect(page.items.length).toBeGreaterThan(0);
    });
  });
}
