import 'reflect-metadata';
import { CacheUnavailableError, InvalidArgumentError } from '@archinest/core';
import { describe, expect, it } from 'vitest';
import { RedisMock } from '../mocks/redis.mock.js';
import { perMinute, perSecond } from './rate-limit-window.js';
import { RateLimiter } from './rate-limiter.js';

function setup(options = {}): { limiter: RateLimiter; redis: RedisMock } {
  const redis = new RedisMock({ now: () => 1_700_000_000_000 });
  return { limiter: new RateLimiter(redis, options), redis };
}

describe('RateLimiter', () => {
  it('allows calls up to the limit and reports what is left', async () => {
    const { limiter } = setup();

    const first = await limiter.consume('ip:1', perMinute(3));
    const second = await limiter.consume('ip:1', perMinute(3));
    const third = await limiter.consume('ip:1', perMinute(3));

    expect([first.remaining, second.remaining, third.remaining]).toEqual([2, 1, 0]);
    expect([first.allowed, second.allowed, third.allowed]).toEqual([true, true, true]);
    expect(first.limit).toBe(3);
  });

  it('blocks past the limit with a retry hint', async () => {
    const { limiter, redis } = setup();
    for (let call = 0; call < 3; call += 1) await limiter.consume('ip:1', perMinute(3));
    redis.advanceTime(20_000);

    const blocked = await limiter.consume('ip:1', perMinute(3));

    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBe(40);
    expect(blocked.resetSeconds).toBe(40);
  });

  it('does not keep counting blocked calls', async () => {
    const { limiter } = setup();
    for (let call = 0; call < 5; call += 1) await limiter.consume('ip:1', perMinute(2));

    expect(await limiter.peek('ip:1', perMinute(2))).toBe(2);
  });

  it('starts a fresh window when the previous one ended', async () => {
    const { limiter, redis } = setup();
    await limiter.consume('ip:1', perSecond(1));
    expect((await limiter.consume('ip:1', perSecond(1))).allowed).toBe(false);

    redis.advanceTime(1_001);

    expect((await limiter.consume('ip:1', perSecond(1))).allowed).toBe(true);
  });

  it('keeps the window start from the first call', async () => {
    const { limiter, redis } = setup();
    await limiter.consume('ip:1', perMinute(10));
    redis.advanceTime(30_000);
    await limiter.consume('ip:1', perMinute(10));

    expect(await redis.keys.pttl('ratelimit:default:10x60000ms:ip:1')).toBe(30_000);
  });

  it('counts each identifier and scope on its own', async () => {
    const { limiter } = setup();
    await limiter.consume('a', perMinute(1), { scope: 'login' });

    expect((await limiter.consume('b', perMinute(1), { scope: 'login' })).allowed).toBe(true);
    expect((await limiter.consume('a', perMinute(1), { scope: 'search' })).allowed).toBe(true);
    expect((await limiter.consume('a', perMinute(1), { scope: 'login' })).allowed).toBe(false);
  });

  it('applies stacked windows and reports the tightest one', async () => {
    const { limiter } = setup();
    const windows = [perSecond(2), perMinute(3)];

    const results = [];
    for (let call = 0; call < 4; call += 1) results.push(await limiter.consume('u', windows));

    expect(results.map((result) => result.allowed)).toEqual([true, true, false, false]);
    expect(results[0]?.remaining).toBe(1);
    expect(results[2]?.limit).toBe(2);
  });

  it('blocks on the long window after the short one resets', async () => {
    const { limiter, redis } = setup();
    const windows = [perSecond(2), perMinute(3)];
    await limiter.consume('u', windows);
    await limiter.consume('u', windows);
    redis.advanceTime(1_500);
    expect((await limiter.consume('u', windows)).allowed).toBe(true);

    const blocked = await limiter.consume('u', windows);

    expect(blocked.allowed).toBe(false);
    expect(blocked.limit).toBe(3);
  });

  it('charges a cost per call and never lets a cost above the limit through', async () => {
    const { limiter } = setup();

    expect((await limiter.consume('u', perMinute(10), { cost: 4 })).remaining).toBe(6);
    expect((await limiter.consume('u', perMinute(10), { cost: 7 })).allowed).toBe(false);
    expect((await limiter.consume('u', perMinute(10), { cost: 6 })).remaining).toBe(0);
    expect((await limiter.consume('x', perMinute(3), { cost: 5 })).allowed).toBe(false);
  });

  it('resets counters', async () => {
    const { limiter } = setup();
    await limiter.consume('u', perMinute(1));

    await limiter.reset('u', perMinute(1));

    expect((await limiter.consume('u', perMinute(1))).allowed).toBe(true);
    expect(await limiter.peek('nobody', perMinute(1))).toBe(0);
  });

  it('uses a custom key prefix', async () => {
    const { limiter, redis } = setup({ keyPrefix: 'rl' });

    await limiter.consume('u', perMinute(1));

    expect(await redis.keys.keys('rl:*')).toHaveLength(1);
  });

  it('validates its input', async () => {
    const { limiter } = setup();

    await expect(limiter.consume('u', [])).rejects.toBeInstanceOf(InvalidArgumentError);
    await expect(limiter.consume('u', perMinute(1), { cost: 0 })).rejects.toBeInstanceOf(InvalidArgumentError);
  });

  describe('when the store is down', () => {
    function broken(): RedisMock {
      const redis = new RedisMock();
      redis.strings.increx = async () => {
        throw new CacheUnavailableError();
      };
      return redis;
    }

    it('lets traffic through by default', async () => {
      const limiter = new RateLimiter(broken());

      const result = await limiter.consume('u', perMinute(5));

      expect(result).toMatchObject({ allowed: true, remaining: 5, limit: 5 });
    });

    it('rejects when failClosed is on', async () => {
      const limiter = new RateLimiter(broken(), { failClosed: true });

      await expect(limiter.consume('u', perMinute(5))).rejects.toBeInstanceOf(CacheUnavailableError);
    });
  });
});
