import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { CacheUnavailableError } from '@archinest/core';
import { RedisMock } from '../mocks/redis.mock.js';
import { CacheService } from './cache.service.js';

function setup(options = {}): { cache: CacheService; redis: RedisMock } {
  const redis = new RedisMock();
  return { cache: new CacheService(redis, options), redis };
}

describe('CacheService get and set', () => {
  it('round trips JSON values with the default ttl', async () => {
    const { cache, redis } = setup();

    await cache.set('user:1', { id: 1, tags: ['a'] });

    expect(await cache.get('user:1')).toEqual({ id: 1, tags: ['a'] });
    expect(await redis.keys.ttl('user:1')).toBe(300);
  });

  it('distinguishes a miss from a stored null', async () => {
    const { cache } = setup();

    expect(await cache.get('absent')).toBeUndefined();
    await cache.set('nothing', null);
    expect(await cache.get('nothing')).toBeNull();
  });

  it('ignores undefined values', async () => {
    const { cache, redis } = setup();

    await cache.set('k', undefined);

    expect(await redis.keys.exists('k')).toBe(0);
  });

  it('supports per call ttl, no expiry and a custom default', async () => {
    const { cache, redis } = setup({ defaultTtlSeconds: 60 });

    await cache.set('a', 1);
    await cache.set('b', 1, 10);
    await cache.set('c', 1, null);

    expect(await redis.keys.ttl('a')).toBe(60);
    expect(await redis.keys.ttl('b')).toBe(10);
    expect(await redis.keys.ttl('c')).toBe(-1);
  });

  it('spreads expiry with jitter', async () => {
    const { cache, redis } = setup({ ttlJitterRatio: 0.5 });
    const ttls = new Set<number>();

    for (let index = 0; index < 20; index += 1) {
      await cache.set(`k${index}`, 1, 100);
      ttls.add(await redis.keys.ttl(`k${index}`));
    }

    expect([...ttls].every((ttl) => ttl >= 100 && ttl <= 150)).toBe(true);
    expect(ttls.size).toBeGreaterThan(1);
  });

  it('prefixes every key', async () => {
    const { cache, redis } = setup({ keyPrefix: 'app:' });

    await cache.set('k', 1);

    expect(await redis.strings.get('app:k')).toBe('1');
    expect(await cache.get('k')).toBe(1);
    expect(await cache.exists('k')).toBe(true);
    expect(await cache.ttl('k')).toBe(300);
    expect(await cache.delete('k')).toBe(1);
  });

  it('treats an undecodable entry as a miss', async () => {
    const { cache, redis } = setup();
    await redis.strings.set('bad', '{not json');

    expect(await cache.get('bad')).toBeUndefined();
  });

  it('builds keys through its key options', () => {
    const { cache } = setup({ keys: { separator: '/' } });

    expect(cache.key('user', 1)).toBe('user/1');
  });

  it('accepts a custom serializer', async () => {
    const { cache, redis } = setup({
      serializer: { serialize: (value: unknown) => `v1|${String(value)}`, deserialize: (text: string) => text.slice(3) },
    });

    await cache.set('k', 'x');

    expect(await redis.strings.get('k')).toBe('v1|x');
    expect(await cache.get('k')).toBe('x');
  });
});

describe('CacheService getOrSet', () => {
  it('loads once and serves later calls from the cache', async () => {
    const { cache } = setup();
    const loader = vi.fn(async () => ({ n: 1 }));

    const first = await cache.getOrSet('k', loader);
    const second = await cache.getOrSet('k', loader);

    expect(first).toEqual({ n: 1 });
    expect(second).toEqual({ n: 1 });
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('shares one load between concurrent callers', async () => {
    const { cache } = setup();
    let release: (value: string) => void = () => undefined;
    const loader = vi.fn(() => new Promise<string>((resolve) => (release = resolve)));

    const calls = Promise.all([cache.getOrSet('k', loader), cache.getOrSet('k', loader), cache.getOrSet('k', loader)]);
    await new Promise((resolve) => setTimeout(resolve, 10));
    release('value');

    expect(await calls).toEqual(['value', 'value', 'value']);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('does not cache failures and lets the next call retry', async () => {
    const { cache } = setup();
    const loader = vi.fn().mockRejectedValueOnce(new Error('db down')).mockResolvedValueOnce('ok');

    await expect(cache.getOrSet('k', loader)).rejects.toThrow('db down');
    expect(await cache.getOrSet('k', loader)).toBe('ok');
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('caches null by default and can skip it', async () => {
    const { cache } = setup();
    const loader = vi.fn(async () => null);

    await cache.getOrSet('a', loader);
    await cache.getOrSet('a', loader);
    await cache.getOrSet('b', loader, { cacheNull: false });
    await cache.getOrSet('b', loader, { cacheNull: false });

    expect(loader).toHaveBeenCalledTimes(3);
  });

  it('does not cache undefined or values rejected by shouldCache', async () => {
    const { cache, redis } = setup();

    await cache.getOrSet('u', () => undefined as unknown as string);
    await cache.getOrSet('s', async () => 5, { shouldCache: (value) => value > 10 });

    expect(await redis.keys.exists('u', 's')).toBe(0);
  });

  it('applies the requested ttl', async () => {
    const { cache, redis } = setup();

    await cache.getOrSet('k', () => 1, { ttlSeconds: 42 });

    expect(await redis.keys.ttl('k')).toBe(42);
  });
});

describe('CacheService resilience', () => {
  function broken(): RedisMock {
    const redis = new RedisMock();
    const failure = async (): Promise<never> => {
      throw new CacheUnavailableError({ error: 'down' });
    };
    redis.strings.get = failure;
    redis.strings.set = failure;
    redis.keys.exists = failure;
    redis.keys.ttl = failure;
    redis.keys.unlink = failure;
    return redis;
  }

  it('falls back to the loader when redis is down and failOpen is on', async () => {
    const cache = new CacheService(broken());
    const loader = vi.fn(async () => 'fresh');

    expect(await cache.getOrSet('k', loader)).toBe('fresh');
    expect(await cache.get('k')).toBeUndefined();
    expect(await cache.exists('k')).toBe(false);
    expect(await cache.ttl('k')).toBe(-2);
    await expect(cache.set('k', 1)).resolves.toBeUndefined();
  });

  it('propagates errors when failOpen is off', async () => {
    const cache = new CacheService(broken(), { failOpen: false });

    await expect(cache.get('k')).rejects.toBeInstanceOf(CacheUnavailableError);
    await expect(cache.set('k', 1)).rejects.toBeInstanceOf(CacheUnavailableError);
    await expect(cache.getOrSet('k', () => 1)).rejects.toBeInstanceOf(CacheUnavailableError);
  });

  it('always propagates eviction failures so stale data is not hidden', async () => {
    const cache = new CacheService(broken());

    await expect(cache.delete('k')).rejects.toBeInstanceOf(CacheUnavailableError);
  });
});

describe('CacheService eviction', () => {
  it('deletes several keys', async () => {
    const { cache } = setup();
    await cache.set('a', 1);
    await cache.set('b', 1);

    expect(await cache.delete('a', 'b', 'c')).toBe(2);
    expect(await cache.delete()).toBe(0);
  });

  it('deletes by pattern across more than one batch', async () => {
    const { cache, redis } = setup({ keyPrefix: 'app:' });
    for (let index = 0; index < 1200; index += 1) await cache.set(`user:${index}`, index);
    await cache.set('order:1', 1);

    expect(await cache.deleteByPattern('user:*')).toBe(1200);

    expect(await redis.keys.keys()).toEqual(['app:order:1']);
    expect(await cache.deleteByPattern('missing:*')).toBe(0);
  });
});
