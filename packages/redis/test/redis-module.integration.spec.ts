import 'reflect-metadata';
import { Injectable } from '@nestjs/common';
import type { INestApplicationContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { CacheAuthenticationError, RedisConfigSection, ResourceLockedError } from '@archinest/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CacheEvict,
  CacheService,
  Cacheable,
  DistributedLock,
  RateLimiter,
  RedisAdapter,
  RedisModule,
  RedisPort,
  WithLock,
  perSecond,
} from '../src/index.js';
import { redisServer } from '../../../test-support/index.js';
import { sleep } from './support/eventually.js';

const redis = await redisServer();
const redisUrl = redis?.value;

afterAll(async () => {
  await redis?.stop();
});

function configFor(url: string): RedisConfigSection {
  const parsed = new URL(url);
  const config = new RedisConfigSection();
  config.MASTER_HOST = parsed.hostname;
  config.PORT = Number(parsed.port || 6379);
  config.DATABASE = 1;
  return config;
}

@Injectable()
class ProductRepository {
  loads = 0;
  readonly rows = new Map<number, string>([[1, 'keyboard']]);

  @Cacheable({ namespace: 'product', ttlSeconds: 30 })
  async find(id: number): Promise<string | null> {
    this.loads += 1;
    return this.rows.get(id) ?? null;
  }

  @CacheEvict({ namespace: 'product', key: (id: number) => id })
  async rename(id: number, name: string): Promise<void> {
    this.rows.set(id, name);
  }

  @WithLock({ key: (id: number) => `product:${id}`, waitMs: 3_000, ttlMs: 5_000 })
  async slowUpdate(id: number, log: string[]): Promise<void> {
    log.push(`start:${id}`);
    await sleep(40);
    log.push(`end:${id}`);
  }
}

describe.skipIf(redisUrl === undefined)('RedisModule against a real server', () => {
  let app: INestApplicationContext;
  let repository: ProductRepository;
  let redis: RedisPort;

  beforeAll(async () => {
    app = await Test.createTestingModule({
      imports: [
        RedisModule.forRoot({
          config: configFor(redisUrl as string),
          cache: { keyPrefix: 'it:' },
          lock: { retryDelayMs: 5, retryJitterMs: 5 },
        }),
      ],
      providers: [ProductRepository],
    }).compile();
    await app.init();
    repository = app.get(ProductRepository);
    redis = app.get(RedisPort);
    await redis.flushDb();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('caches repository reads and evicts them on write', async () => {
    expect(await repository.find(1)).toBe('keyboard');
    expect(await repository.find(1)).toBe('keyboard');
    expect(repository.loads).toBe(1);
    expect(await redis.strings.get('it:product:1')).toBe('"keyboard"');
    expect(await redis.keys.ttl('it:product:1')).toBeGreaterThan(20);

    await repository.rename(1, 'mouse');

    expect(await redis.keys.exists('it:product:1')).toBe(0);
    expect(await repository.find(1)).toBe('mouse');
    expect(repository.loads).toBe(2);
  });

  it('deletes by pattern with unlink in batches', async () => {
    const cache = app.get(CacheService);
    for (let index = 0; index < 700; index += 1) await cache.set(`bulk:${index}`, index);
    await cache.set('keep', 1);

    expect(await cache.deleteByPattern('bulk:*')).toBe(700);
    expect(await redis.keys.keys('it:*')).toContain('it:keep');
    expect(await redis.keys.keys('it:bulk:*')).toEqual([]);
  });

  it('serialises @WithLock sections', async () => {
    const log: string[] = [];

    await Promise.all([repository.slowUpdate(7, log), repository.slowUpdate(7, log), repository.slowUpdate(7, log)]);

    expect(log).toHaveLength(6);
    for (let index = 0; index < log.length; index += 2) {
      expect(log[index]).toBe('start:7');
      expect(log[index + 1]).toBe('end:7');
    }
  });

  it('shares a lock between two independent connections', async () => {
    const other = new RedisAdapter(configFor(redisUrl as string));
    await other.connect();
    try {
      const mine = app.get(DistributedLock);
      const theirs = new DistributedLock(other);

      const handle = await mine.acquire('shared', { ttlMs: 5_000 });
      await expect(theirs.acquire('shared')).rejects.toBeInstanceOf(ResourceLockedError);
      await handle.release();

      expect(await theirs.tryAcquire('shared')).not.toBeNull();
    } finally {
      await other.close();
    }
  });

  it('expires a lock lease on the server', async () => {
    const lock = app.get(DistributedLock);
    const stale = await lock.acquire('lease', { ttlMs: 80 });

    await sleep(150);

    const fresh = await lock.acquire('lease');
    expect(await stale.release()).toBe(false);
    expect(await fresh.isHeld()).toBe(true);
    await fresh.release();
  });

  it('limits calls with a fixed window that resets', async () => {
    const limiter = app.get(RateLimiter);
    const window = { limit: 2, windowMs: 400 };

    const results = [];
    for (let call = 0; call < 3; call += 1) results.push(await limiter.consume('client-1', window, { scope: 'it' }));
    expect(results.map((result) => result.allowed)).toEqual([true, true, false]);
    expect(results[2]?.retryAfterSeconds).toBe(1);

    await sleep(450);

    expect((await limiter.consume('client-1', window, { scope: 'it' })).allowed).toBe(true);
    expect((await limiter.consume('x', perSecond(1), { scope: 'it' })).remaining).toBe(0);
  });

  it('keeps counting correctly under concurrency', async () => {
    const limiter = app.get(RateLimiter);
    const window = { limit: 10, windowMs: 5_000 };

    const results = await Promise.all(Array.from({ length: 25 }, () => limiter.consume('burst', window, { scope: 'it' })));

    expect(results.filter((result) => result.allowed)).toHaveLength(10);
    expect(await limiter.peek('burst', window, 'it')).toBe(10);
  });

  it('delivers pub/sub messages between independent connections', async () => {
    const other = new RedisAdapter(configFor(redisUrl as string));
    await other.connect();
    try {
      const received: string[] = [];
      const subscription = await other.pubsub.subscribe('it:events', (message) => received.push(message));

      await redis.pubsub.publish('it:events', 'one');
      await redis.pubsub.publish('it:events', 'two');
      await sleep(100);

      expect(received).toEqual(['one', 'two']);
      await subscription.unsubscribe();
    } finally {
      await other.close();
    }
  });

  it('reports a healthy server', async () => {
    const adapter = app.get(RedisAdapter);

    const health = await adapter.check();

    expect(health['redis']?.status).toBe('up');
  });
});

describe.skipIf(redisUrl === undefined)('RedisAdapter ACL handling', () => {
  it('maps permission and authentication failures', async () => {
    const admin = new RedisAdapter(configFor(redisUrl as string));
    await admin.connect();
    try {
      await admin.client.call('ACL', 'SETUSER', 'archinest-limited', 'on', '>pw', '~*', '+get', '+ping');

      const limited = configFor(redisUrl as string);
      limited.USERNAME = 'archinest-limited';
      limited.PASSWORD = 'pw';
      const restricted = new RedisAdapter(limited);
      await restricted.connect();
      expect(await restricted.strings.get('anything')).toBeNull();
      await expect(restricted.strings.set('k', 'v')).rejects.toMatchObject({ code: 'CACHE_AUTH_FAILED' });
      await restricted.close();

      const wrong = configFor(redisUrl as string);
      wrong.USERNAME = 'archinest-limited';
      wrong.PASSWORD = 'nope';
      const rejected = new RedisAdapter(wrong);
      await expect(rejected.connect()).rejects.toBeInstanceOf(CacheAuthenticationError);
      await rejected.close();
    } finally {
      await admin.client.call('ACL', 'DELUSER', 'archinest-limited');
      await admin.close();
    }
  });
});
