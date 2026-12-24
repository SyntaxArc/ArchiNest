import { describe, expect, it } from 'vitest';
import { stableStringify } from './json.utils.js';

describe('stableStringify', () => {
  it('orders keys and encodes bigint', () => {
    expect(stableStringify({ b: 1, a: { d: 1, c: 2 } })).toBe('{"a":{"c":2,"d":1},"b":1}');
    expect(stableStringify([1n])).toBe('["1n"]');
  });

  it('keeps sets of objects and numbers that JSON cannot write apart', () => {
    expect(stableStringify(new Set([{ a: 1 }]))).not.toBe(stableStringify(new Set([{ a: 2 }])));
    expect(stableStringify(new Set([2, 1]))).toBe(stableStringify(new Set([1, 2])));
    expect(stableStringify([Number.NaN])).not.toBe(stableStringify([null]));
  });
});
