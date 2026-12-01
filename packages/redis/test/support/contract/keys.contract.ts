import { beforeEach, describe, expect, it } from 'vitest';
import { CacheWrongTypeError } from '@archinest/core';
import type { RedisPort } from '../../../src/index.js';
import { collect, sleep } from '../eventually.js';

export function describeKeysContract(current: () => RedisPort): void {
  describe('keys', () => {
    let redis: RedisPort;

    beforeEach(() => {
      redis = current();
    });

    it('expires keys', async () => {
      await redis.strings.set('short', 'v', { px: 60 });
      expect(await redis.keys.exists('short')).toBe(1);
      await sleep(120);
      expect(await redis.strings.get('short')).toBeNull();
      expect(await redis.keys.exists('short')).toBe(0);
    });

    it('changes expiry with expire, pexpire and persist', async () => {
      await redis.strings.set('x', 'v');
      expect(await redis.keys.expire('x', 50)).toBe(true);
      expect(await redis.keys.ttl('x')).toBeGreaterThan(45);
      expect(await redis.keys.persist('x')).toBe(true);
      expect(await redis.keys.persist('x')).toBe(false);
      expect(await redis.keys.pexpire('x', 60_000)).toBe(true);
      expect(await redis.keys.pttl('x')).toBeGreaterThan(50_000);
      expect(await redis.keys.expire('absent', 5)).toBe(false);
    });

    it('counts and removes keys', async () => {
      await redis.strings.mset({ d1: '1', d2: '2', d3: '3' });
      expect(await redis.keys.exists('d1', 'd2', 'zz')).toBe(2);
      expect(await redis.keys.delete('d1', 'zz')).toBe(1);
      expect(await redis.keys.unlink('d2', 'd3')).toBe(2);
      expect(await redis.keys.exists('d1', 'd2', 'd3')).toBe(0);
      expect(await redis.keys.delete()).toBe(0);
    });

    it('reports the type of a key', async () => {
      await redis.strings.set('s', '1');
      await redis.lists.rpush('l', 'a');
      await redis.sets.sadd('st', 'a');
      await redis.sortedSets.zadd('z', { a: 1 });
      await redis.hashes.hset('h', 'f', 'v');
      expect(await redis.keys.type('s')).toBe('string');
      expect(await redis.keys.type('l')).toBe('list');
      expect(await redis.keys.type('st')).toBe('set');
      expect(await redis.keys.type('z')).toBe('zset');
      expect(await redis.keys.type('h')).toBe('hash');
      expect(await redis.keys.type('none')).toBe('none');
    });

    it('finds keys by pattern', async () => {
      await redis.strings.mset({ 'user:1': 'a', 'user:2': 'b', 'order:1': 'c' });
      expect((await redis.keys.keys('user:*')).sort()).toEqual(['user:1', 'user:2']);
      expect((await redis.keys.keys()).sort()).toEqual(['order:1', 'user:1', 'user:2']);
      expect((await redis.keys.keys('user:?')).length).toBe(2);
      expect(await redis.keys.keys('user:[1]')).toEqual(['user:1']);
    });

    it('scans keys page by page and as an iterator', async () => {
      const expected: string[] = [];
      for (let index = 0; index < 25; index += 1) {
        expected.push(`scan:${String(index).padStart(2, '0')}`);
        await redis.strings.set(`scan:${String(index).padStart(2, '0')}`, '1');
      }
      await redis.strings.set('other', '1');
      expect(await collect(redis.keys.scanIter({ match: 'scan:*', count: 7 }))).toEqual(expected);
      const seen: string[] = [];
      let cursor = '0';
      do {
        const page = await redis.keys.scan(cursor, { match: 'scan:*', count: 10 });
        seen.push(...page.items);
        cursor = page.cursor;
      } while (cursor !== '0');
      expect([...new Set(seen)].sort()).toEqual(expected);
    });

    it('visits every key even when keys are deleted during the scan', async () => {
      const expected = Array.from({ length: 60 }, (_, index) => `del:${String(index).padStart(2, '0')}`);
      await redis.strings.mset(Object.fromEntries(expected.map((key) => [key, '1'])));
      const seen: string[] = [];

      for await (const key of redis.keys.scanIter({ match: 'del:*', count: 7 })) {
        seen.push(key);
        await redis.keys.delete(key);
      }

      expect(seen.sort()).toEqual(expected);
      expect(await redis.keys.keys('del:*')).toEqual([]);
    });

    it('filters scan by type', async () => {
      await redis.strings.set('str', '1');
      await redis.lists.rpush('lst', 'a');
      expect(await collect(redis.keys.scanIter({ type: 'list' }))).toEqual(['lst']);
    });

    it('raises a typed error on a wrong type', async () => {
      await redis.strings.set('plain', 'v');
      await expect(redis.hashes.hget('plain', 'f')).rejects.toBeInstanceOf(CacheWrongTypeError);
      await expect(redis.lists.lpush('plain', 'x')).rejects.toMatchObject({ code: 'CACHE_WRONG_TYPE' });
    });

    describe('compare and act', () => {
      it('deletes only when the value matches', async () => {
        await redis.strings.set('lock', 'token-a');
        expect(await redis.keys.deleteIfEquals('lock', 'token-b')).toBe(false);
        expect(await redis.strings.get('lock')).toBe('token-a');
        expect(await redis.keys.deleteIfEquals('lock', 'token-a')).toBe(true);
        expect(await redis.strings.get('lock')).toBeNull();
        expect(await redis.keys.deleteIfEquals('lock', 'token-a')).toBe(false);
      });

      it('extends expiry only when the value matches', async () => {
        await redis.strings.set('lease', 'me', { px: 1000 });
        expect(await redis.keys.pexpireIfEquals('lease', 'other', 60_000)).toBe(false);
        expect(await redis.keys.pttl('lease')).toBeLessThanOrEqual(1000);
        expect(await redis.keys.pexpireIfEquals('lease', 'me', 60_000)).toBe(true);
        expect(await redis.keys.pttl('lease')).toBeGreaterThan(50_000);
      });
    });
  });
}
