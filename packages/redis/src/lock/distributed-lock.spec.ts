import 'reflect-metadata';
import { Injectable } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { CacheUnavailableError, ResourceLockedError } from '@archinest/core';
import { RedisMock } from '../mocks/redis.mock.js';
import { RedisModule } from '../redis.module.js';
import { DistributedLock } from './distributed-lock.js';
import { WithLock } from './with-lock.decorator.js';

function setup(options = {}): { lock: DistributedLock; redis: RedisMock } {
  const redis = new RedisMock();
  return { lock: new DistributedLock(redis, options), redis };
}

describe('DistributedLock', () => {
  it('acquires a free lock and stores an owner token with a ttl', async () => {
    const { lock, redis } = setup();

    const handle = await lock.acquire('orders:1', { ttlMs: 5_000 });

    expect(handle.key).toBe('lock:orders:1');
    expect(await redis.strings.get('lock:orders:1')).toBe(handle.token);
    expect(await redis.keys.pttl('lock:orders:1')).toBeGreaterThan(4_000);
    expect(await handle.isHeld()).toBe(true);
  });

  it('refuses a second owner and says who asked', async () => {
    const { lock } = setup();
    await lock.acquire('job');

    await expect(lock.acquire('job')).rejects.toBeInstanceOf(ResourceLockedError);
    expect(await lock.tryAcquire('job')).toBeNull();
  });

  it('releases only its own token', async () => {
    const { lock, redis } = setup();
    const first = await lock.acquire('job', { ttlMs: 1_000 });
    redis.advanceTime(1_001);
    const second = await lock.acquire('job');

    expect(await first.release()).toBe(false);
    expect(await redis.strings.get('lock:job')).toBe(second.token);
    expect(await second.release()).toBe(true);
    expect(await redis.keys.exists('lock:job')).toBe(0);
  });

  it('release is idempotent', async () => {
    const { lock } = setup();
    const handle = await lock.acquire('job');

    expect(await handle.release()).toBe(true);
    expect(await handle.release()).toBe(false);
    expect(handle.isReleased).toBe(true);
    expect(await handle.isHeld()).toBe(false);
    expect(await handle.extend()).toBe(false);
  });

  it('extends the lease only while it still owns the lock', async () => {
    const { lock, redis } = setup();
    const handle = await lock.acquire('job', { ttlMs: 1_000 });

    expect(await handle.extend(60_000)).toBe(true);
    expect(await redis.keys.pttl('lock:job')).toBeGreaterThan(50_000);

    redis.advanceTime(61_000);
    expect(await handle.extend(60_000)).toBe(false);
  });

  it('lets another caller in once the lease expired', async () => {
    const { lock, redis } = setup();
    await lock.acquire('job', { ttlMs: 500 });

    redis.advanceTime(501);

    expect(await lock.tryAcquire('job')).not.toBeNull();
  });

  it('waits for a busy lock and gets it when released in time', async () => {
    const { lock } = setup({ retryDelayMs: 5, retryJitterMs: 0 });
    const holder = await lock.acquire('job');
    setTimeout(() => void holder.release(), 40);

    const waiter = await lock.acquire('job', { waitMs: 1_000 });

    expect(waiter.token).not.toBe(holder.token);
  });

  it('gives up after waitMs', async () => {
    const { lock } = setup({ retryDelayMs: 5, retryJitterMs: 0 });
    await lock.acquire('job');
    const started = Date.now();

    await expect(lock.acquire('job', { waitMs: 60 })).rejects.toBeInstanceOf(ResourceLockedError);

    expect(Date.now() - started).toBeGreaterThanOrEqual(55);
  });

  it('honours a custom prefix and default ttl', async () => {
    const { lock, redis } = setup({ keyPrefix: 'mutex/', defaultTtlMs: 9_000 });

    await lock.acquire('x');

    expect(await redis.keys.pttl('mutex/x')).toBeGreaterThan(8_000);
  });

  it('serialises concurrent critical sections', async () => {
    const { lock } = setup({ retryDelayMs: 2, retryJitterMs: 0 });
    let inside = 0;
    let overlap = false;
    const section = async (): Promise<void> => {
      await lock.withLock(
        'critical',
        async () => {
          inside += 1;
          overlap ||= inside > 1;
          await new Promise((resolve) => setTimeout(resolve, 10));
          inside -= 1;
        },
        { waitMs: 5_000 },
      );
    };

    await Promise.all([section(), section(), section(), section()]);

    expect(overlap).toBe(false);
  });

  describe('withLock', () => {
    it('returns the result and frees the lock', async () => {
      const { lock, redis } = setup();

      const result = await lock.withLock('job', async (handle) => `held:${await handle.isHeld()}`);

      expect(result).toBe('held:true');
      expect(await redis.keys.exists('lock:job')).toBe(0);
    });

    it('frees the lock when the work throws and rethrows', async () => {
      const { lock, redis } = setup();

      await expect(
        lock.withLock('job', async () => {
          throw new Error('work failed');
        }),
      ).rejects.toThrow('work failed');

      expect(await redis.keys.exists('lock:job')).toBe(0);
    });

    it('does not fail the work when the release cannot reach redis', async () => {
      const { lock, redis } = setup();
      redis.keys.deleteIfEquals = async () => {
        throw new CacheUnavailableError();
      };

      await expect(lock.withLock('job', async () => 'done')).resolves.toBe('done');
    });

    it('does not run the work when the lock is taken', async () => {
      const { lock } = setup();
      await lock.acquire('job');
      let ran = false;

      await expect(
        lock.withLock('job', async () => {
          ran = true;
        }),
      ).rejects.toBeInstanceOf(ResourceLockedError);

      expect(ran).toBe(false);
    });
  });
});

@Injectable()
class Jobs {
  running = 0;
  maxRunning = 0;

  @WithLock({ key: (id: string) => `job:${id}`, waitMs: 2_000, ttlMs: 5_000 })
  async run(id: string, millis: number): Promise<string> {
    this.running += 1;
    this.maxRunning = Math.max(this.maxRunning, this.running);
    await new Promise((resolve) => setTimeout(resolve, millis));
    this.running -= 1;
    return id;
  }

  @WithLock({ key: 'singleton' })
  async only(): Promise<string> {
    await new Promise((resolve) => setTimeout(resolve, 30));
    return 'ran';
  }
}

describe('@WithLock', () => {
  async function jobs(): Promise<{ jobs: Jobs; redis: RedisMock }> {
    const moduleRef = await Test.createTestingModule({
      imports: [RedisModule.forTesting({ lock: { retryDelayMs: 2, retryJitterMs: 0 } })],
      providers: [Jobs],
    }).compile();
    return { jobs: moduleRef.get(Jobs), redis: moduleRef.get(RedisMock) };
  }

  it('runs calls for the same key one at a time', async () => {
    const { jobs: service } = await jobs();

    const results = await Promise.all([service.run('a', 20), service.run('a', 20), service.run('a', 20)]);

    expect(results).toEqual(['a', 'a', 'a']);
    expect(service.maxRunning).toBe(1);
  });

  it('lets different keys run in parallel', async () => {
    const { jobs: service } = await jobs();

    await Promise.all([service.run('a', 30), service.run('b', 30)]);

    expect(service.maxRunning).toBe(2);
  });

  it('uses a fixed key and fails fast when busy', async () => {
    const { jobs: service } = await jobs();

    const outcomes = await Promise.allSettled([service.only(), service.only()]);

    expect(outcomes.map((outcome) => outcome.status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  it('frees the key after the call', async () => {
    const { jobs: service, redis } = await jobs();

    await service.run('z', 1);

    expect(await redis.keys.exists('lock:job:z')).toBe(0);
  });

  it('fails loudly without a lock service and rejects non methods', async () => {
    class Lonely {
      @WithLock({ key: 'k' })
      async go(): Promise<void> {}
    }

    expect(() => new Lonely().go()).toThrow('found no DistributedLock');
    expect(() => WithLock({ key: 'k' })({}, 'field', { value: 1 })).toThrow(TypeError);
  });
});
