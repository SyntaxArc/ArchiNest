import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TtlCache, clearTtlCache, ttlCacheSize } from './ttl-cache.decorator.js';

class Rates {
  calls = 0;
  failures = 0;

  constructor(readonly endpoint = 'default') {}

  @TtlCache({ ttlSeconds: 60, maxSize: 3 })
  rate(currency: string): number {
    this.calls += 1;
    return currency.length;
  }

  @TtlCache({ ttlSeconds: 60 })
  async load(id: number): Promise<{ id: number }> {
    this.calls += 1;
    return { id };
  }

  @TtlCache({ ttlSeconds: 60 })
  flaky(): string {
    this.failures += 1;
    if (this.failures === 1) throw new Error('first call fails');
    return 'ok';
  }

  @TtlCache({ ttlSeconds: 60 })
  nothing(): undefined {
    this.calls += 1;
    return undefined;
  }

  @TtlCache({ ttlSeconds: 60, perInstance: true })
  describe(): string {
    this.calls += 1;
    return this.endpoint;
  }

  @TtlCache({ ttlSeconds: 60, copyResults: true })
  list(): string[] {
    this.calls += 1;
    return ['a'];
  }

  @TtlCache({ ttlSeconds: () => 1 })
  short(): number {
    this.calls += 1;
    return this.calls;
  }

  @TtlCache()
  callback(handler: () => number): number {
    this.calls += 1;
    return handler();
  }

  @TtlCache()
  typed(value: unknown): string {
    this.calls += 1;
    return typeof value;
  }
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('@TtlCache', () => {
  it('caches by arguments and shares the cache between instances', () => {
    const first = new Rates();
    const second = new Rates();

    first.rate('EUR');
    first.rate('EUR');
    second.rate('EUR');
    first.rate('USDT');

    expect(first.calls).toBe(2);
    expect(second.calls).toBe(0);
  });

  it('expires entries after the ttl', () => {
    const rates = new Rates();
    rates.short();
    rates.short();
    expect(rates.calls).toBe(1);

    vi.advanceTimersByTime(1_001);

    rates.short();
    expect(rates.calls).toBe(2);
  });

  it('evicts the least recently used entry beyond maxSize', () => {
    const rates = new Rates();
    rates.rate('a');
    rates.rate('bb');
    rates.rate('ccc');
    rates.rate('a');
    rates.rate('dddd');
    const before = rates.calls;

    rates.rate('a');
    expect(rates.calls).toBe(before);
    rates.rate('bb');

    expect(rates.calls).toBe(before + 1);
    expect(ttlCacheSize(rates, 'rate')).toBe(3);
  });

  it('caches the awaited value of async methods', async () => {
    const rates = new Rates();

    const first = await rates.load(1);
    const second = await rates.load(1);

    expect(first).toEqual({ id: 1 });
    expect(second).toBe(first);
    expect(rates.calls).toBe(1);
  });

  it('does not cache exceptions', () => {
    const rates = new Rates();

    expect(() => rates.flaky()).toThrow('first call fails');
    expect(rates.flaky()).toBe('ok');
    expect(rates.flaky()).toBe('ok');
    expect(rates.failures).toBe(2);
  });

  it('caches undefined results', () => {
    const rates = new Rates();
    rates.nothing();
    rates.nothing();

    expect(rates.calls).toBe(1);
  });

  it('keeps a cache per instance when asked', () => {
    const a = new Rates('a');
    const b = new Rates('b');

    expect(a.describe()).toBe('a');
    expect(b.describe()).toBe('b');
    expect(a.describe()).toBe('a');
    expect(a.calls).toBe(1);
    expect(b.calls).toBe(1);

    clearTtlCache(a, 'describe');
    a.describe();
    b.describe();
    expect(a.calls).toBe(2);
    expect(b.calls).toBe(1);
    expect(ttlCacheSize(b, 'describe')).toBe(1);
  });

  it('clears the shared cache for every instance', () => {
    const first = new Rates();
    const second = new Rates();
    first.rate('EUR');

    clearTtlCache(first, 'rate');
    second.rate('EUR');

    expect(second.calls).toBe(1);
  });

  it('can hand out copies so callers cannot corrupt the cache', () => {
    const rates = new Rates();

    rates.list().push('mutated');

    expect(rates.list()).toEqual(['a']);
  });

  it('bypasses the cache for arguments that cannot be keyed', () => {
    const rates = new Rates();
    const cyclic: Record<string, unknown> = {};
    cyclic['self'] = cyclic;

    rates.callback(() => 1);
    rates.callback(() => 1);
    rates.typed(cyclic);
    rates.typed(cyclic);

    expect(rates.calls).toBe(4);
  });

  it('keeps argument types apart', () => {
    const rates = new Rates();

    expect(rates.typed(1)).toBe('number');
    expect(rates.typed('1')).toBe('string');
    expect(rates.calls).toBe(2);
  });

  it('keeps the method name and rejects undecorated methods in clearTtlCache', () => {
    expect(Rates.prototype.rate.name).toBe('rate');
    expect(() => clearTtlCache(new Rates(), 'constructor')).toThrow(TypeError);
    expect(() => ttlCacheSize(new Rates(), 'missing')).toThrow(TypeError);
  });

  it('rejects non method targets', () => {
    expect(() => TtlCache()({}, 'field', { value: 1 })).toThrow(TypeError);
  });
});
