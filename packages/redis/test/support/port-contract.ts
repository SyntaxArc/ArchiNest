import { beforeEach, describe, expect, it } from 'vitest';
import { CacheError, CacheWrongTypeError } from '../../src/index.js';
import type { RedisPort } from '../../src/index.js';
import { eventually, sleep } from './eventually.js';

export interface ContractTarget {
  port: RedisPort;
}

async function collect(iterable: AsyncIterable<string>): Promise<string[]> {
  const found: string[] = [];
  for await (const item of iterable) found.push(item);
  return found.sort();
}

export function describePortContract(label: string, target: () => ContractTarget): void {
  describe(`RedisPort contract: ${label}`, () => {
    let redis: RedisPort;

    beforeEach(async () => {
      redis = target().port;
      await redis.flushDb();
    });

    describe('strings and keys', () => {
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

      it('increments and decrements', async () => {
        expect(await redis.incrBy('c')).toBe(1);
        expect(await redis.incrBy('c', 5)).toBe(6);
        expect(await redis.decrBy('c', 2)).toBe(4);
        expect(await redis.incrByFloat('f', 1.5)).toBe(1.5);
        expect(await redis.incrByFloat('f', 0.25)).toBe(1.75);
        await redis.set('text', 'abc');
        await expect(redis.incrBy('text')).rejects.toBeInstanceOf(CacheError);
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

    describe('hashes', () => {
      it('stores fields', async () => {
        expect(await redis.hset('h', 'a', '1')).toBe(1);
        expect(await redis.hset('h', 'a', '2')).toBe(0);
        expect(await redis.hset('h', { b: 3, c: 'x' })).toBe(2);
        expect(await redis.hget('h', 'a')).toBe('2');
        expect(await redis.hget('h', 'zz')).toBeNull();
        expect(await redis.hgetall('h')).toEqual({ a: '2', b: '3', c: 'x' });
        expect(await redis.hmget('h', 'a', 'zz', 'c')).toEqual(['2', null, 'x']);
        expect((await redis.hkeys('h')).sort()).toEqual(['a', 'b', 'c']);
        expect((await redis.hvals('h')).sort()).toEqual(['2', '3', 'x']);
        expect(await redis.hlen('h')).toBe(3);
        expect(await redis.hexists('h', 'b')).toBe(true);
        expect(await redis.hexists('h', 'q')).toBe(false);
      });

      it('deletes fields and drops an empty hash', async () => {
        await redis.hset('h', { a: 1, b: 2 });
        expect(await redis.hdel('h', 'a', 'zz')).toBe(1);
        expect(await redis.hdel('h', 'b')).toBe(1);
        expect(await redis.exists('h')).toBe(0);
        expect(await redis.hgetall('h')).toEqual({});
      });

      it('increments a field', async () => {
        expect(await redis.hincrBy('h', 'n')).toBe(1);
        expect(await redis.hincrBy('h', 'n', 4)).toBe(5);
      });
    });

    describe('lists', () => {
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

    describe('sets', () => {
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

    describe('sorted sets', () => {
      beforeEach(async () => {
        await redis.zadd('z', { a: 1, b: 2, c: 3, d: 4 });
      });

      it('adds with options', async () => {
        expect(await redis.zadd('z', { a: 10, e: 5 }, { nx: true })).toBe(1);
        expect(await redis.zscore('z', 'a')).toBe(1);
        expect(await redis.zadd('z', { a: 10, zz: 1 }, { xx: true })).toBe(0);
        expect(await redis.zadd('z', { a: 11 }, { xx: true, ch: true })).toBe(1);
        expect(await redis.zadd('z', { a: 5 }, { gt: true, ch: true })).toBe(0);
        expect(await redis.zadd('z', { a: 5 }, { lt: true, ch: true })).toBe(1);
        expect(await redis.zscore('z', 'a')).toBe(5);
        expect(await redis.zscore('z', 'missing')).toBeNull();
      });

      it('counts, ranks and increments', async () => {
        expect(await redis.zcard('z')).toBe(4);
        expect(await redis.zcount('z', 2, 3)).toBe(2);
        expect(await redis.zcount('z', '(2', '+inf')).toBe(2);
        expect(await redis.zrank('z', 'c')).toBe(2);
        expect(await redis.zrank('z', 'nope')).toBeNull();
        expect(await redis.zincrby('z', 2.5, 'a')).toBe(3.5);
        expect(await redis.zrank('z', 'a')).toBe(2);
      });

      it('ranges by index', async () => {
        expect(await redis.zrange('z', 0, -1)).toEqual(['a', 'b', 'c', 'd']);
        expect(await redis.zrange('z', 1, 2)).toEqual(['b', 'c']);
        expect(await redis.zrange('z', 0, 1, { withScores: true })).toEqual([
          { member: 'a', score: 1 },
          { member: 'b', score: 2 },
        ]);
        expect(await redis.zrange('z', 0, 1, { desc: true })).toEqual(['d', 'c']);
        expect(await redis.zrevrange('z', 0, 1)).toEqual(['d', 'c']);
        expect(await redis.zrevrange('z', 0, 0, { withScores: true })).toEqual([{ member: 'd', score: 4 }]);
        expect(await redis.zrange('z', 10, 20)).toEqual([]);
      });

      it('ranges by score and lexicographically', async () => {
        expect(await redis.zrangebyscore('z', 2, 3)).toEqual(['b', 'c']);
        expect(await redis.zrangebyscore('z', '-inf', '(3')).toEqual(['a', 'b']);
        expect(await redis.zrangebyscore('z', 1, 4, { offset: 1, count: 2, withScores: true })).toEqual([
          { member: 'b', score: 2 },
          { member: 'c', score: 3 },
        ]);
        expect(await redis.zrange('z', 4, 2, { byScore: true, desc: true })).toEqual(['d', 'c', 'b']);
        await redis.zadd('lex', { a: 0, b: 0, c: 0, d: 0 });
        expect(await redis.zrange('lex', '[b', '(d', { byLex: true })).toEqual(['b', 'c']);
        expect(await redis.zrange('lex', '-', '+', { byLex: true, offset: 0, count: 2 })).toEqual(['a', 'b']);
      });

      it('pops the extremes', async () => {
        expect(await redis.zpopmin('z')).toEqual([{ member: 'a', score: 1 }]);
        expect(await redis.zpopmax('z', 2)).toEqual([
          { member: 'd', score: 4 },
          { member: 'c', score: 3 },
        ]);
        expect(await redis.zpopmin('empty')).toEqual([]);
        expect(await redis.zrem('z', 'b', 'q')).toBe(1);
        expect(await redis.exists('z')).toBe(0);
      });

      it('unions and intersects', async () => {
        await redis.zadd('z2', { b: 10, c: 20, x: 1 });
        expect(await redis.zunion(['z', 'z2'])).toEqual(['a', 'x', 'd', 'b', 'c']);
        expect(await redis.zunion(['z', 'z2'], { withScores: true, aggregate: 'MAX' })).toEqual([
          { member: 'a', score: 1 },
          { member: 'x', score: 1 },
          { member: 'd', score: 4 },
          { member: 'b', score: 10 },
          { member: 'c', score: 20 },
        ]);
        expect(await redis.zinter(['z', 'z2'], { withScores: true })).toEqual([
          { member: 'b', score: 12 },
          { member: 'c', score: 23 },
        ]);
        expect(await redis.zinter({ z: 2, z2: 1 }, { withScores: true, aggregate: 'MIN' })).toEqual([
          { member: 'b', score: 4 },
          { member: 'c', score: 6 },
        ]);
      });
    });

    describe('pub/sub', () => {
      it('delivers messages to channel and pattern subscribers', async () => {
        const direct: string[] = [];
        const patterned: string[] = [];
        const channelSubscription = await redis.subscribe('news', (message, channel) => direct.push(`${channel}:${message}`));
        const patternSubscription = await redis.psubscribe('ne*', (message, channel, pattern) =>
          patterned.push(`${pattern}|${channel}:${message}`),
        );
        expect(await redis.pubsubChannels('news')).toEqual(['news']);
        await redis.publish('news', 'hello');
        await redis.publish('other', 'ignored');
        await eventually(() => direct.length === 1 && patterned.length === 1);
        expect(direct).toEqual(['news:hello']);
        expect(patterned).toEqual(['ne*|news:hello']);
        await channelSubscription.unsubscribe();
        await patternSubscription.unsubscribe();
        await redis.publish('news', 'after');
        await sleep(50);
        expect(direct).toHaveLength(1);
      });
    });

    describe('pipelines', () => {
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
        expect(await redis.ttl('p1')).toBeGreaterThan(90);
      });

      it('runs commands without a transaction', async () => {
        await redis.set('x', '1');
        const results = await redis.getPipeline(false).delete('x').srem('s', 'a').zrem('z', 'a').hdel('h', 'f').exec();
        expect(results).toEqual([1, 0, 0, 0]);
      });

      it('raises a mapped error when a queued command fails', async () => {
        await redis.set('str', 'v');
        await expect(redis.getPipeline().incrBy('str').exec()).rejects.toBeInstanceOf(CacheError);
      });
    });

    describe('cluster and admin', () => {
      it('reports no cluster data outside cluster mode', async () => {
        expect(await redis.clusterInfo()).toBeNull();
        expect(await redis.clusterNodes()).toBeNull();
        expect(await redis.clusterSlots()).toBeNull();
        expect(await redis.clusterKeySlot('k')).toBeNull();
        expect(await redis.clusterCountKeysInSlot(1)).toBeNull();
        expect(await redis.clusterGetKeysInSlot(1, 5)).toBeNull();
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
        await redis.set('a', '1');
        expect(await redis.flushDb()).toBe(true);
        expect(await redis.exists('a')).toBe(0);
      });
    });
  });
}
