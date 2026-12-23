import { describe, expect, it } from 'vitest';
import { TokenLookupCache } from './userinfo-cache.js';

describe('TokenLookupCache', () => {
  it('fetches every time without a TTL and reuses a value until it expires with one', async () => {
    let now = 0;
    let reads = 0;
    const cache = new TokenLookupCache<number>(() => now);
    const fetch = async (): Promise<number> => (reads += 1);

    expect(await cache.lookup('token', 0, fetch)).toBe(1);
    expect(await cache.lookup('token', 0, fetch)).toBe(2);
    expect(await cache.lookup('token', 10, fetch)).toBe(3);
    expect(await cache.lookup('token', 10, fetch)).toBe(3);
    now = 10_000;
    expect(await cache.lookup('token', 10, fetch)).toBe(4);
  });

  it('does not keep a value the caller rejects', async () => {
    let reads = 0;
    const cache = new TokenLookupCache<number>(() => 0);
    const fetch = async (): Promise<number> => (reads += 1);

    expect(await cache.lookup('token', 10, fetch, (value) => value > 1)).toBe(1);
    expect(await cache.lookup('token', 10, fetch, (value) => value > 1)).toBe(2);
    expect(await cache.lookup('token', 10, fetch, (value) => value > 1)).toBe(2);
  });
});
