import 'reflect-metadata';
import { TtlCache } from '@archinest/core';
import type { TtlCacheOptions } from '@archinest/core';

export interface Counter {
  calls: number;
}

export interface CachedSubject {
  counter: Counter;
  invoke(args: unknown[]): unknown;
  owner: object;
  method: string;
}

export interface DoublerInstance {
  double(value: number): number;
}

export function doublerClass(counter: Counter, options: TtlCacheOptions = {}): new () => DoublerInstance {
  class Doubler implements DoublerInstance {
    @TtlCache(options)
    double(value: number): number {
      counter.calls += 1;
      return value * 2;
    }
  }
  return Doubler;
}

export function doubler(options: TtlCacheOptions = {}): CachedSubject {
  const counter: Counter = { calls: 0 };
  const owner = new (doublerClass(counter, options))();
  return { counter, owner, method: 'double', invoke: (args) => owner.double(args[0] as number) };
}

export function variadic(options: TtlCacheOptions = {}): CachedSubject {
  const counter: Counter = { calls: 0 };
  class Variadic {
    @TtlCache(options)
    echo(...values: unknown[]): unknown[] {
      counter.calls += 1;
      return values;
    }
  }
  const owner = new Variadic();
  return { counter, owner, method: 'echo', invoke: (args) => owner.echo(...args) };
}

export function summing(options: TtlCacheOptions = {}): CachedSubject {
  const counter: Counter = { calls: 0 };
  class Summing {
    @TtlCache(options)
    add(x: number, options_: { y: number }): number {
      counter.calls += 1;
      return x + options_.y;
    }
  }
  const owner = new Summing();
  return { counter, owner, method: 'add', invoke: (args) => owner.add(args[0] as number, args[1] as { y: number }) };
}

export function nothing(options: TtlCacheOptions = {}): CachedSubject {
  const counter: Counter = { calls: 0 };
  class Nothing {
    @TtlCache(options)
    find(_value: number): undefined {
      counter.calls += 1;
      return undefined;
    }
  }
  const owner = new Nothing();
  return { counter, owner, method: 'find', invoke: (args) => owner.find(args[0] as number) };
}

export function failing(options: TtlCacheOptions = {}): CachedSubject {
  const counter: Counter = { calls: 0 };
  class Failing {
    @TtlCache(options)
    explode(_value: number): number {
      counter.calls += 1;
      throw new RangeError('boom');
    }
  }
  const owner = new Failing();
  return { counter, owner, method: 'explode', invoke: (args) => owner.explode(args[0] as number) };
}

export function asyncDoubler(options: TtlCacheOptions = {}): CachedSubject {
  const counter: Counter = { calls: 0 };
  class AsyncDoubler {
    @TtlCache(options)
    async double(value: number): Promise<number> {
      counter.calls += 1;
      await Promise.resolve();
      return value * 2;
    }
  }
  const owner = new AsyncDoubler();
  return { counter, owner, method: 'double', invoke: (args) => owner.double(args[0] as number) };
}

export function asyncFailing(options: TtlCacheOptions = {}): CachedSubject {
  const counter: Counter = { calls: 0 };
  class AsyncFailing {
    @TtlCache(options)
    async explode(_value: number): Promise<number> {
      counter.calls += 1;
      await Promise.resolve();
      throw new RangeError('async boom');
    }
  }
  const owner = new AsyncFailing();
  return { counter, owner, method: 'explode', invoke: (args) => owner.explode(args[0] as number) };
}

export function lister(options: TtlCacheOptions = {}): CachedSubject {
  const counter: Counter = { calls: 0 };
  class Lister {
    @TtlCache(options)
    items(_key: number): number[] {
      counter.calls += 1;
      return [0, 1];
    }
  }
  const owner = new Lister();
  return { counter, owner, method: 'items', invoke: (args) => owner.items(args[0] as number) };
}

export interface Valued {
  value: number;
  read(key: number): number;
}

export function valuedClass(options: TtlCacheOptions = {}): new (value: number) => Valued {
  class ValuedImpl implements Valued {
    constructor(public value: number) {}

    @TtlCache(options)
    read(_key: number): number {
      return this.value;
    }
  }
  return ValuedImpl;
}

export interface Pair {
  first(key: number): number;
  second(key: number): number;
}

export function pairClass(counter: Counter): new () => Pair {
  class PairImpl implements Pair {
    @TtlCache()
    first(key: number): number {
      counter.calls += 1;
      return key + 1;
    }

    @TtlCache()
    second(key: number): number {
      counter.calls += 1;
      return key + 2;
    }
  }
  return PairImpl;
}

export function hierarchy(): { child: { compute(value: number): string } } {
  class Base {
    @TtlCache()
    compute(value: number): string {
      return `base:${value}`;
    }
  }
  class Child extends Base {
    @TtlCache()
    override compute(value: number): string {
      return `child:${super.compute(value)}`;
    }
  }
  return { child: new Child() };
}
