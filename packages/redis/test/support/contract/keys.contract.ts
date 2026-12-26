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
      await redis.set('short', 'v', { px: 60 });
      expect(await redis.exists('short')).toBe(1);
      await sleep(120);
      expect(await redis.get('short')).toBeNull();
      expect(await redis.exists('short')).toBe(0);
    });

    it('changes expiry with expire, pexpire and persist', async () => {
      await redis.set('x', 'v');
      expect(await redis.expire('x', 50)).toBe(true);
      expect(await redis.ttl('x')).toBeGreaterThan(45);
      expect(await redis.persist('x')).toBe(true);
      expect(await redis.persist('x')).toBe(false);
      expect(await redis.pexpire('x', 60_000)).toBe(true);
      expect(await redis.pttl('x')).toBeGreaterThan(50_000);
      expect(await redis.expire('absent', 5)).toBe(false);
    });

    it('counts and removes keys', async () => {
      await redis.mset({ d1: '1', d2: '2', d3: '3' });
      expect(await redis.exists('d1', 'd2', 'zz')).toBe(2);
      expect(await redis.delete('d1', 'zz')).toBe(1);
      expect(await redis.unlink('d2', 'd3')).toBe(2);
      expect(await redis.exists('d1', 'd2', 'd3')).toBe(0);
      expect(await redis.delete()).toBe(0);
    });

    it('reports the type of a key', async () => {
      await redis.set('s', '1');
      await redis.rpush('l', 'a');
      await redis.sadd('st', 'a');
      await redis.zadd('z', { a: 1 });
      await redis.hset('h', 'f', 'v');
      expect(await redis.type('s')).toBe('string');
      expect(await redis.type('l')).toBe('list');
      expect(await redis.type('st')).toBe('set');
      expect(await redis.type('z')).toBe('zset');
      expect(await redis.type('h')).toBe('hash');
      expect(await redis.type('none')).toBe('none');
    });

    it('finds keys by pattern', async () => {
      await redis.mset({ 'user:1': 'a', 'user:2': 'b', 'order:1': 'c' });
      expect((await redis.keys('user:*')).sort()).toEqual(['user:1', 'user:2']);
      expect((await redis.keys()).sort()).toEqual(['order:1', 'user:1', 'user:2']);
      expect((await redis.keys('user:?')).length).toBe(2);
      expect(await redis.keys('user:[1]')).toEqual(['user:1']);
    });

    it('scans keys page by page and as an iterator', async () => {
      const expected: string[] = [];
      for (let index = 0; index < 25; index += 1) {
        expected.push(`scan:${String(index).padStart(2, '0')}`);
        await redis.set(`scan:${String(index).padStart(2, '0')}`, '1');
      }
      await redis.set('other', '1');
      expect(await collect(redis.scanIter({ match: 'scan:*', count: 7 }))).toEqual(expected);
      const seen: string[] = [];
      let cursor = '0';
      do {
        const page = await redis.scan(cursor, { match: 'scan:*', count: 10 });
        seen.push(...page.items);
        cursor = page.cursor;
      } while (cursor !== '0');
      expect([...new Set(seen)].sort()).toEqual(expected);
    });

    it('visits every key even when keys are deleted during the scan', async () => {
      const expected = Array.from({ length: 60 }, (_, index) => `del:${String(index).padStart(2, '0')}`);
      await redis.mset(Object.fromEntries(expected.map((key) => [key, '1'])));
      const seen: string[] = [];

      for await (const key of redis.scanIter({ match: 'del:*', count: 7 })) {
        seen.push(key);
        await redis.delete(key);
      }

      expect(seen.sort()).toEqual(expected);
      expect(await redis.keys('del:*')).toEqual([]);
    });

    it('filters scan by type', async () => {
      await redis.set('str', '1');
      await redis.rpush('lst', 'a');
      expect(await collect(redis.scanIter({ type: 'list' }))).toEqual(['lst']);
    });

    it('raises a typed error on a wrong type', async () => {
      await redis.set('plain', 'v');
      await expect(redis.hget('plain', 'f')).rejects.toBeInstanceOf(CacheWrongTypeError);
      await expect(redis.lpush('plain', 'x')).rejects.toMatchObject({ code: 'CACHE_WRONG_TYPE' });
    });

    describe('compare and act', () => {
      it('deletes only when the value matches', async () => {
        await redis.set('lock', 'token-a');
        expect(await redis.deleteIfEquals('lock', 'token-b')).toBe(false);
        expect(await redis.get('lock')).toBe('token-a');
        expect(await redis.deleteIfEquals('lock', 'token-a')).toBe(true);
        expect(await redis.get('lock')).toBeNull();
        expect(await redis.deleteIfEquals('lock', 'token-a')).toBe(false);
      });

      it('extends expiry only when the value matches', async () => {
        await redis.set('lease', 'me', { px: 1000 });
        expect(await redis.pexpireIfEquals('lease', 'other', 60_000)).toBe(false);
        expect(await redis.pttl('lease')).toBeLessThanOrEqual(1000);
        expect(await redis.pexpireIfEquals('lease', 'me', 60_000)).toBe(true);
        expect(await redis.pttl('lease')).toBeGreaterThan(50_000);
      });
    });
  });
}
