import { describe, expect, it } from 'vitest';
import { buildCacheKey, cacheKeyBuilder, stableStringify } from './cache-key.js';

describe('buildCacheKey', () => {
  it('joins the namespace and parts with a colon', () => {
    expect(buildCacheKey('user', [42])).toBe('user:42');
    expect(buildCacheKey('user', ['a', 'b', true, 7n])).toBe('user:a:b:true:7');
    expect(buildCacheKey('user', [])).toBe('user');
  });

  it('writes null, undefined and dates explicitly', () => {
    expect(buildCacheKey('k', [null, undefined])).toBe('k:null:undefined');
    expect(buildCacheKey('k', [new Date('2026-01-02T03:04:05.000Z')])).toBe('k:2026-01-02T03:04:05.000Z');
  });

  it('hashes objects independent of property order', () => {
    const first = buildCacheKey('search', [{ page: 1, filter: { b: 2, a: 1 } }]);
    const second = buildCacheKey('search', [{ filter: { a: 1, b: 2 }, page: 1 }]);
    const other = buildCacheKey('search', [{ filter: { a: 1, b: 3 }, page: 1 }]);

    expect(first).toBe(second);
    expect(first).not.toBe(other);
    expect(first).toMatch(/^search:h-[0-9a-f]{16}$/);
  });

  it('hashes maps, sets and arrays deterministically', () => {
    expect(buildCacheKey('k', [new Set(['b', 'a'])])).toBe(buildCacheKey('k', [new Set(['a', 'b'])]));
    expect(buildCacheKey('k', [new Map([['x', 1], ['y', 2]])])).toBe(buildCacheKey('k', [new Map([['y', 2], ['x', 1]])]));
    expect(buildCacheKey('k', [[1, 2]])).not.toBe(buildCacheKey('k', [[2, 1]]));
  });

  it('hashes long strings so keys stay short', () => {
    const key = buildCacheKey('k', ['x'.repeat(500)]);

    expect(key.length).toBeLessThan(40);
    expect(buildCacheKey('k', ['x'.repeat(500)])).toBe(key);
    expect(buildCacheKey('k', ['y'.repeat(500)])).not.toBe(key);
  });

  it('honours separator and max part length options', () => {
    expect(buildCacheKey('user', [1, 2], { separator: '/' })).toBe('user/1/2');
    expect(buildCacheKey('k', ['abcdef'], { maxPartLength: 3 })).toMatch(/^k:h-/);
  });
});

describe('cacheKeyBuilder', () => {
  it('binds a namespace', () => {
    const userKey = cacheKeyBuilder('user');

    expect(userKey(1)).toBe('user:1');
    expect(userKey('a', 2)).toBe('user:a:2');
  });
});

describe('stableStringify', () => {
  it('orders keys and encodes bigint', () => {
    expect(stableStringify({ b: 1, a: { d: 1, c: 2 } })).toBe('{"a":{"c":2,"d":1},"b":1}');
    expect(stableStringify([1n])).toBe('["1n"]');
  });
});
