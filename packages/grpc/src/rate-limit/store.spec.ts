import { RedisMock } from '@archinest/redis';
import { describe, expect, it } from 'vitest';
import { InMemoryRateLimitStore, redisRateLimitStore } from './store.js';

const take = { byInt: 1, uBound: 2, saturate: true, px: 1000, enx: true };

describe('rate limit stores', () => {
  it('stops at the upper bound and expires the window', async () => {
    let now = 0;
    const store = new InMemoryRateLimitStore(() => now);
    expect(await store.increx('k', take)).toEqual([1, 1]);
    expect(await store.increx('k', take)).toEqual([2, 1]);
    expect(await store.increx('k', take)).toEqual([2, 0]);
    expect(await store.pttl('k')).toBe(1000);
    now = 1001;
    expect(await store.pttl('k')).toBe(-2);
    expect(await store.increx('k', take)).toEqual([1, 1]);
  });

  it('counts through a Redis port', async () => {
    const store = redisRateLimitStore(new RedisMock());
    await store.increx('k', take);
    expect(await store.increx('k', take)).toEqual([2, 1]);
    expect(await store.increx('k', take)).toEqual([2, 0]);
    expect(await store.pttl('k')).toBeGreaterThan(0);
  });
});
