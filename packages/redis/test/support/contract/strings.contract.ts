import { beforeEach, describe, expect, it } from 'vitest';
import { CacheError } from '@archinest/core';
import type { RedisPort } from '../../../src/index.js';
import { sleep } from '../eventually.js';

export function describeStringsContract(current: () => RedisPort): void {
  describe('strings', () => {
    let redis: RedisPort;

    beforeEach(() => {
      redis = current();
    });

    it('keeps binary values byte for byte', async () => {
      const bytes = Buffer.from([0x00, 0xff, 0xfe, 0x41]);
      await redis.set('bin', bytes);
      await redis.hset('binhash', { field: bytes });
      expect(await redis.getBuffer('bin')).toEqual(bytes);
      expect(await redis.hgetBuffer('binhash', 'field')).toEqual(bytes);
      expect(await redis.append('bin', Buffer.from([0x80]))).toBe(5);
      expect(await redis.getBuffer('bin')).toEqual(Buffer.from([0x00, 0xff, 0xfe, 0x41, 0x80]));
      expect(await redis.getBuffer('missing')).toBeNull();
    });

    it('sets and gets values', async () => {
      expect(await redis.get('missing')).toBeNull();
      expect(await redis.set('a', 'one')).toBe(true);
      expect(await redis.get('a')).toBe('one');
      await redis.set('n', 42);
      expect(await redis.get('n')).toBe('42');
    });

    it('honours nx and xx', async () => {
      expect(await redis.set('k', '1', { nx: true })).toBe(true);
      expect(await redis.set('k', '2', { nx: true })).toBe(false);
      expect(await redis.get('k')).toBe('1');
      expect(await redis.set('other', 'x', { xx: true })).toBe(false);
      expect(await redis.set('k', '3', { xx: true })).toBe(true);
      expect(await redis.get('k')).toBe('3');
    });

    it('sets expiry with ex, px and keepTtl', async () => {
      await redis.set('e', 'v', { ex: 100 });
      expect(await redis.ttl('e')).toBeGreaterThan(95);
      await redis.set('p', 'v', { px: 5000 });
      expect(await redis.pttl('p')).toBeGreaterThan(4000);
      await redis.set('e', 'w', { keepTtl: true });
      expect(await redis.ttl('e')).toBeGreaterThan(95);
      await redis.set('e', 'x');
      expect(await redis.ttl('e')).toBe(-1);
      expect(await redis.ttl('absent')).toBe(-2);
      expect(await redis.pttl('absent')).toBe(-2);
    });

    it('swaps and deletes in one step', async () => {
      await redis.set('g', 'old');
      expect(await redis.getSet('g', 'new')).toBe('old');
      expect(await redis.get('g')).toBe('new');
      expect(await redis.getSet('fresh', 'v')).toBeNull();
      expect(await redis.getDel('g')).toBe('new');
      expect(await redis.getDel('g')).toBeNull();
    });

    it('reads and writes several keys', async () => {
      expect(await redis.mset({ m1: 'a', m2: 2, m3: 'c' })).toBe(true);
      expect(await redis.mget('m1', 'nope', 'm2', 'm3')).toEqual(['a', null, '2', 'c']);
      expect(await redis.mget()).toEqual([]);
    });

    it('appends', async () => {
      expect(await redis.append('ap', 'ab')).toBe(2);
      expect(await redis.append('ap', 'cd')).toBe(4);
      expect(await redis.get('ap')).toBe('abcd');
    });

    it('increments and decrements', async () => {
      expect(await redis.incrBy('c')).toBe(1);
      expect(await redis.incrBy('c', 5)).toBe(6);
      expect(await redis.decrBy('c', 2)).toBe(4);
      expect(await redis.incrByFloat('f', 1.5)).toBe(1.5);
      expect(await redis.incrByFloat('f', 0.25)).toBe(1.75);
      await redis.set('text', 'abc');
      await expect(redis.incrBy('text')).rejects.toBeInstanceOf(CacheError);
    });

    describe('increx', () => {
      it('increments within bounds and rejects past the upper bound', async () => {
        expect(await redis.increx('r', { uBound: 2 })).toEqual([1, 1]);
        expect(await redis.increx('r', { uBound: 2 })).toEqual([2, 1]);
        expect(await redis.increx('r', { uBound: 2 })).toEqual([2, 0]);
      });

      it('saturates at a bound', async () => {
        await redis.set('s', '9');
        expect(await redis.increx('s', { byInt: 5, uBound: 10, saturate: true })).toEqual([10, 1]);
        expect(await redis.increx('s', { byInt: -50, lBound: 0, saturate: true })).toEqual([0, -10]);
        expect(await redis.increx('s', { byInt: -1, lBound: 0 })).toEqual([0, 0]);
      });

      it('does not create a key when nothing was applied', async () => {
        expect(await redis.increx('never', { byInt: 5, uBound: 0 })).toEqual([0, 0]);
        expect(await redis.exists('never')).toBe(0);
      });

      it('sets the window expiry once with enx', async () => {
        await redis.increx('w', { px: 5000, enx: true });
        const first = await redis.pttl('w');
        expect(first).toBeGreaterThan(3000);
        await sleep(30);
        await redis.increx('w', { px: 5000, enx: true });
        expect(await redis.pttl('w')).toBeLessThan(first);
      });

      it('supports ex, persist and float steps', async () => {
        await redis.increx('x', { ex: 100 });
        expect(await redis.ttl('x')).toBeGreaterThan(95);
        await redis.increx('x', { persist: true });
        expect(await redis.ttl('x')).toBe(-1);
        expect(await redis.increx('fl', { byFloat: 0.5 })).toEqual([0.5, 0.5]);
        expect(await redis.increx('fl', { byFloat: 0.25 })).toEqual([0.75, 0.25]);
      });

      it('rejects conflicting options', async () => {
        await expect(redis.increx('bad', { byInt: 1, byFloat: 1 })).rejects.toThrow(TypeError);
        await expect(redis.increx('bad', { ex: 1, px: 1 })).rejects.toThrow(TypeError);
      });
    });
  });
}
