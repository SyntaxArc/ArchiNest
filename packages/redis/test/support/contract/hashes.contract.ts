import { beforeEach, describe, expect, it } from 'vitest';
import type { RedisPort } from '../../../src/index.js';

export function describeHashesContract(current: () => RedisPort): void {
  describe('hashes', () => {
    let redis: RedisPort;

    beforeEach(() => {
      redis = current();
    });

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
}
