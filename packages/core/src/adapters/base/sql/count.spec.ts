import { describe, expect, it, vi } from 'vitest';
import { CountCache, countRows, parsePlanRows } from './count.js';

const strategy = (total: number, estimate?: number | null) => ({
  exact: vi.fn(async () => total),
  bounded: vi.fn(async (limit: number) => Math.min(total, limit)),
  ...(estimate === undefined ? {} : { estimate: vi.fn(async () => estimate) }),
});

describe('countRows', () => {
  it('counts exactly without a threshold or up to it', async () => {
    expect(await countRows(strategy(25), undefined)).toEqual({ totalCount: 25, estimated: false });
    expect(await countRows(strategy(25), 25)).toEqual({ totalCount: 25, estimated: false });
  });

  it('estimates above the threshold, never below what was counted', async () => {
    expect(await countRows(strategy(25, 40), 10)).toEqual({ totalCount: 40, estimated: true });
    expect(await countRows(strategy(25, 3), 10)).toEqual({ totalCount: 11, estimated: true });
  });

  it('falls back to the exact count without an estimate', async () => {
    expect(await countRows(strategy(25, null), 10)).toEqual({ totalCount: 25, estimated: false });
  });
});

describe('CountCache', () => {
  it('reuses a total until it expires and evicts the oldest entry', async () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    const cache = new CountCache({ maxSize: 1, ttlSeconds: 1 });
    const count = vi.fn(async () => ({ totalCount: 1, estimated: false }));
    await cache.total('a', count);
    await cache.total('a', count);
    expect(count).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1500);
    await cache.total('a', count);
    await cache.total('b', count);
    await cache.total('a', count);
    expect(count).toHaveBeenCalledTimes(4);
    vi.useRealTimers();
  });
});

describe('parsePlanRows', () => {
  it('reads the planner estimate and refuses other shapes', () => {
    expect(parsePlanRows('[{"Plan":{"Plan Rows":12}}]')).toBe(12);
    expect(parsePlanRows([{}])).toBeNull();
  });
});
