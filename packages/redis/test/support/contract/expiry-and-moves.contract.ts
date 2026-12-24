import { beforeEach, describe, expect, it } from 'vitest';
import type { RedisPort } from '../../../src/index.js';

export function describeNewCommandContract(current: () => RedisPort): void {
  describe('member expiry, moves and counts', () => {
    let redis: RedisPort;

    beforeEach(() => {
      redis = current();
    });

    it('expires individual set members', async () => {
      expect(await redis.sets.saddex('s', ['first', 'second'], { ex: 60 })).toBe(true);
      expect(await redis.sets.sexpire('s', 90, ['first', 'missing'], { gt: true })).toEqual([1, -2]);
      expect(await redis.sets.sexpire('s', 10, ['first'], { nx: true })).toEqual([0]);
      expect(await redis.sets.sttl('s', 'first', 'second')).toEqual([90, 60]);
      expect(await redis.sets.spersist('s', 'first', 'first', 'missing')).toEqual([1, -1, -2]);
      expect(await redis.sets.sexpiretime('s', 'first')).toEqual([-1]);
      expect(await redis.sets.spexpire('s', 0, ['second'])).toEqual([2]);
      expect(await redis.sets.smembers('s')).toEqual(new Set(['first']));
      expect(await redis.sets.sttl('absent', 'first')).toEqual([-2]);
    });

    it('adds members only when the group condition holds', async () => {
      expect(await redis.sets.saddex('s', ['a', 'b'], { ex: 300 })).toBe(true);
      expect(await redis.sets.saddex('s', ['b', 'c'], { mnx: true, ex: 60 })).toBe(false);
      expect(await redis.sets.saddex('s', ['a', 'd'], { mxx: true })).toBe(false);
      expect(await redis.sets.saddex('s', ['a', 'c'], { keepTtl: true })).toBe(true);
      expect(await redis.sets.sttl('s', 'a', 'b', 'c')).toEqual([300, 300, -1]);
      expect(await redis.sets.saddex('s', ['a'])).toBe(true);
      expect(await redis.sets.sttl('s', 'a')).toEqual([-1]);
    });

    it('counts differences and unions up to a limit', async () => {
      await redis.sets.sadd('{c}a', 'first', 'shared');
      await redis.sets.sadd('{c}b', 'shared', 'last');
      expect(await redis.sets.sdiffcard(['{c}a', '{c}b'])).toBe(1);
      expect(await redis.sets.sunioncard(['{c}a', '{c}b'])).toBe(3);
      expect(await redis.sets.sunioncard(['{c}a', '{c}b'], { limit: 2 })).toBe(2);
    });

    it('moves batches between lists', async () => {
      await redis.lists.rpush('{l}a', 'one', 'two', 'three');
      expect(await redis.lists.lmovem('{l}a', '{l}b', 'LEFT', 'RIGHT', { count: 2, ordering: 'BULK' })).toEqual([
        'one',
        'two',
      ]);
      expect(await redis.lists.blmovem('{l}a', '{l}b', 'LEFT', 'RIGHT', 0.2)).toEqual(['three']);
      expect(await redis.lists.blmovem('{l}a', '{l}b', 'LEFT', 'RIGHT', 0.01)).toBeNull();
      expect(await redis.lists.lmovem('{l}b', '{l}c', 'LEFT', 'LEFT', { count: 2, ordering: 'OBO' })).toEqual([
        'two',
        'one',
      ]);
      expect(await redis.lists.lmovem('{l}b', '{l}c', 'LEFT', 'LEFT', { count: 5, ordering: 'BULK', exactly: true })).toBeNull();
    });

    it('wakes a blocked list move when elements arrive', async () => {
      const moved = redis.lists.blmovem('{w}a', '{w}b', 'LEFT', 'RIGHT', 2, { count: 2, ordering: 'BULK', exactly: true });
      await redis.lists.rpush('{w}a', 'x');
      await redis.lists.rpush('{w}a', 'y');
      expect(await moved).toEqual(['x', 'y']);
    });

    it('moves sorted set members with their scores', async () => {
      await redis.sortedSets.zadd('{z}a', { a: 1, b: 2, c: 3, d: 4 });
      expect(await redis.sortedSets.zmove('{z}a', '{z}b', 'MIN')).toEqual([{ member: 'a', score: 1 }]);
      expect(await redis.sortedSets.zmove('{z}a', '{z}b', { min: 2, max: 2 })).toEqual([{ member: 'b', score: 2 }]);
      expect(await redis.sortedSets.bzmove('{z}a', '{z}b', 'MAX', 0.2)).toEqual([{ member: 'd', score: 4 }]);
      expect(await redis.sortedSets.zmovemember('{z}a', '{z}b', ['c', 'missing'], { nx: true })).toEqual([
        { member: 'c', score: 3 },
      ]);
      expect(await redis.sortedSets.zmove('{z}a', '{z}b', 'MIN')).toBeNull();
      expect(await redis.sortedSets.zcard('{z}b')).toBe(4);
    });

    it('counts occurrences when combining sorted sets', async () => {
      await redis.sortedSets.zadd('{n}a', { a: 1, b: 2 });
      await redis.sortedSets.zadd('{n}b', { b: 3, c: 4 });
      expect(await redis.sortedSets.zunion(['{n}a', '{n}b'], { aggregate: 'COUNT', withScores: true })).toEqual([
        { member: 'a', score: 1 },
        { member: 'c', score: 1 },
        { member: 'b', score: 2 },
      ]);
      expect(await redis.sortedSets.zinter(['{n}a', '{n}b'], { aggregate: 'COUNT', withScores: true })).toEqual([
        { member: 'b', score: 2 },
      ]);
    });

    it('increments a score through ZADD and returns old string values through SET', async () => {
      expect(await redis.sortedSets.zadd('z', { a: 2 }, { incr: true })).toBe(2);
      expect(await redis.sortedSets.zadd('z', { a: 3 }, { incr: true })).toBe(5);
      expect(await redis.sortedSets.zadd('z', { a: 1 }, { incr: true, nx: true })).toBeNull();
      expect(await redis.strings.set('k', 'one', { get: true })).toBeNull();
      expect(await redis.strings.set('k', 'two', { get: true })).toBe('one');
      expect(await redis.strings.set('k', 'three', { get: true, nx: true })).toBe('two');
      expect(await redis.strings.get('k')).toBe('two');
    });

    it('returns bit positions, key blessings and sketch creation', async () => {
      await redis.strings.set('bits', 'A');
      expect(await redis.strings.bitRangeIntArray('bits', 0, 7, { unit: 'BIT' })).toEqual([1, 7]);
      expect(await redis.strings.bitRangeIntArray('bits', 0, 7, { unit: 'BIT', limit: 2, zeros: true })).toEqual([0, 2]);
      expect(await redis.strings.bitRangeIntArray('bits', 0, -1, { limit: 1 })).toEqual([1, 7]);
      expect(await redis.keys.blessSet('bits', 'NO-EVICT')).toBe(1);
      expect(await redis.keys.blessGet('bits')).toEqual(['NO-EVICT']);
      expect((await redis.keys.blessScan('0', 'NO-EVICT', { count: 1000 })).items).toContain('bits');
      expect(await redis.keys.blessClear('bits', 'NO-EVICT')).toBe(1);
      await expect(redis.keys.blessSet('absent', 'NO-EVICT')).rejects.toThrow();
      expect(await redis.cmsInitByDim('dim', 12, 5, { cellSize: 1 })).toBe(true);
      expect(await redis.cmsInitByProb('prob', 0.01, 0.05, { cellSize: 2 })).toBe(true);
      await expect(redis.cmsInitByDim('dim', 12, 5)).rejects.toThrow();
      expect((await redis.clientList()).length).toBeGreaterThan(0);
    });
  });
}
