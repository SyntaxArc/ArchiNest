import 'reflect-metadata';
import assert from 'node:assert/strict';
import { TtlCache, clearTtlCache, ttlCacheSize } from '@archinest/core';
import type { TtlCacheOptions } from '@archinest/core';
import { CacheEvict, CachePut, CacheService, Cacheable, buildCacheKey } from '@archinest/redis';
import { Given, Then, When } from '@cucumber/cucumber';
import { Injectable } from '@nestjs/common';
import type { ScenarioContext } from '../scenario_context.js';
import { captureError, sleep } from '../test_helpers.js';
import { attempt, bootRedisApp, connectAdapter, redisOf, resultOf, setResult, unreachableAdapter } from './redis_adapter_steps.js';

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

function subject(world: ScenarioContext): CachedSubject {
  return world.require<CachedSubject>('cache-subject');
}

async function invoke(world: ScenarioContext, args: unknown[]): Promise<void> {
  const target = subject(world);
  const before = target.counter.calls;
  const error = await captureError(async () => {
    world.store('cache-result', await target.invoke(args));
  });
  world.store('error', error);
  world.store('cache-executed', target.counter.calls > before);
}

Given('a function decorated with TtlCache', function (this: ScenarioContext) {
  this.store('cache-subject', doubler());
});

Given('a function decorated with TtlCache with TTL {int} seconds', function (this: ScenarioContext, seconds: number) {
  this.store('cache-subject', doubler({ ttlSeconds: seconds }));
});

Given('a function decorated with TtlCache with a TTL computed as {int} seconds', function (this: ScenarioContext, seconds: number) {
  this.store('cache-subject', doubler({ ttlSeconds: () => seconds }));
});

Given('a function decorated with TtlCache with maxSize {int}', function (this: ScenarioContext, size: number) {
  this.store('cache-subject', doubler({ maxSize: size }));
});

Given('a function that returns undefined decorated with TtlCache', function (this: ScenarioContext) {
  this.store('cache-subject', nothing());
});

Given('a function that raises exceptions decorated with TtlCache', function (this: ScenarioContext) {
  this.store('cache-subject', failing());
});

Given('an async function that raises exceptions decorated with TtlCache', function (this: ScenarioContext) {
  this.store('cache-subject', asyncFailing());
});

Given('an async function decorated with TtlCache', function (this: ScenarioContext) {
  this.store('cache-subject', asyncDoubler());
});

Given('a function with multiple parameters decorated with TtlCache', function (this: ScenarioContext) {
  this.store('cache-subject', summing());
});

Given('a function that echoes its arguments decorated with TtlCache', function (this: ScenarioContext) {
  this.store('cache-subject', variadic());
});

Given('a function returning a list decorated with TtlCache copyResults {word}', function (this: ScenarioContext, flag: string) {
  this.store('cache-subject', lister({ copyResults: flag === 'true' }));
});

When('I call the function with argument {int}', async function (this: ScenarioContext, value: number) {
  await invoke(this, [value]);
});

When('I call the function again with argument {int}', async function (this: ScenarioContext, value: number) {
  await invoke(this, [value]);
});

When('I await the function with argument {int}', async function (this: ScenarioContext, value: number) {
  await invoke(this, [value]);
});

When(/^I call the function with arguments ((?:\d+, )*\d+)$/, async function (this: ScenarioContext, list: string) {
  for (const value of list.split(', ').map(Number)) await invoke(this, [value]);
});

When('I call the function with {int} different arguments', async function (this: ScenarioContext, count: number) {
  for (let value = 0; value < count; value += 1) await invoke(this, [value]);
});

When('I wait for {float} seconds', async function (this: ScenarioContext, seconds: number) {
  await sleep(seconds * 1000);
});

When('I clear the cache', function (this: ScenarioContext) {
  const target = subject(this);
  clearTtlCache(target.owner, target.method);
});

When('I call the function with positional {int} and object y={int}', async function (this: ScenarioContext, x: number, y: number) {
  await invoke(this, [x, { y }]);
});

When(/^I call the echo function with the object (\{.*\})$/, async function (this: ScenarioContext, json: string) {
  await invoke(this, [JSON.parse(json) as unknown]);
});

When('I call the echo function with the string {string}', async function (this: ScenarioContext, text: string) {
  await invoke(this, [text]);
});

When('I call the echo function with the number {int}', async function (this: ScenarioContext, value: number) {
  await invoke(this, [value]);
});

When('I call the echo function with a function argument', async function (this: ScenarioContext) {
  await invoke(this, [() => 1]);
});

When('I call the list function and mutate the result', async function (this: ScenarioContext) {
  await invoke(this, [1]);
  this.require<number[]>('cache-result').push('mut' as unknown as number);
});

When(
  '{int} callers call the function with argument {int} concurrently',
  async function (this: ScenarioContext, callers: number, value: number) {
    const target = subject(this);
    const outcomes = await Promise.allSettled(Array.from({ length: callers }, async () => target.invoke([value])));
    this.store('cache-outcomes', outcomes);
  },
);

When('TtlCache is applied to a property descriptor holding a number', async function (this: ScenarioContext) {
  this.store('error', await captureError(() => TtlCache()({}, 'value', { value: 5 })));
});

Then('the function should be executed', function (this: ScenarioContext) {
  assert.equal(this.require<boolean>('cache-executed'), true);
});

Then('the function should be executed again', function (this: ScenarioContext) {
  assert.equal(this.require<boolean>('cache-executed'), true);
});

Then('the function should not be executed again', function (this: ScenarioContext) {
  assert.equal(this.require<boolean>('cache-executed'), false);
});

Then('the cached result should be {int}', function (this: ScenarioContext, expected: number) {
  assert.equal(this.require<number>('cache-result'), expected);
});

Then('the cached result should be undefined', function (this: ScenarioContext) {
  assert.equal(this.require<unknown>('cache-result'), undefined);
});

Then('the execution count should be {int}', function (this: ScenarioContext, expected: number) {
  const counter = this.get<Counter>('cache-counter') ?? subject(this).counter;
  assert.equal(counter.calls, expected);
});

Then('the cache should hold {int} entries', function (this: ScenarioContext, expected: number) {
  const target = subject(this);
  assert.equal(ttlCacheSize(target.owner, target.method), expected);
});

Then('an exception should be raised', function (this: ScenarioContext) {
  assert.ok(this.get('error') instanceof RangeError);
});

Then('calling the list function again should return {string}', async function (this: ScenarioContext, expected: string) {
  await invoke(this, [1]);
  assert.equal(this.require<unknown[]>('cache-result').join(','), expected);
});

Then('no caller should have raised an error', function (this: ScenarioContext) {
  const outcomes = this.require<PromiseSettledResult<unknown>[]>('cache-outcomes');
  assert.ok(outcomes.every((outcome) => outcome.status === 'fulfilled'));
});

Then('every caller should have received {int}', function (this: ScenarioContext, expected: number) {
  const outcomes = this.require<PromiseSettledResult<unknown>[]>('cache-outcomes');
  for (const outcome of outcomes) {
    assert.ok(outcome.status === 'fulfilled');
    assert.equal(outcome.value, expected);
  }
});

Given('a class with a cached method', function (this: ScenarioContext) {
  const counter: Counter = { calls: 0 };
  this.store('cache-counter', counter);
  this.store('cache-class', doublerClass(counter));
});

Given('a class with multiple cached methods', function (this: ScenarioContext) {
  const counter: Counter = { calls: 0 };
  this.store('cache-counter', counter);
  this.store('cache-pair', new (pairClass(counter))());
});

Given('a class with a plain method', function (this: ScenarioContext) {
  class Plain {
    run(): number {
      return 1;
    }
  }
  this.store('cache-plain', new Plain());
});

Given(
  'a class whose cached method returns its instance value with perInstance {word}',
  function (this: ScenarioContext, flag: string) {
    this.store('cache-valued-class', valuedClass({ perInstance: flag === 'true' }));
  },
);

Given('a parent and child class with same-named cached methods', function (this: ScenarioContext) {
  this.store('cache-hierarchy', hierarchy());
});

When('I create an instance and call the cached method with argument {int}', function (this: ScenarioContext, value: number) {
  const counter = this.require<Counter>('cache-counter');
  const instance = new (this.require<new () => DoublerInstance>('cache-class'))();
  this.store('cache-instance', instance);
  const before = counter.calls;
  this.store('cache-result', instance.double(value));
  this.store('cache-executed', counter.calls > before);
});

When('I call the cached method again with argument {int}', function (this: ScenarioContext, value: number) {
  const counter = this.require<Counter>('cache-counter');
  const before = counter.calls;
  this.store('cache-result', this.require<DoublerInstance>('cache-instance').double(value));
  this.store('cache-executed', counter.calls > before);
});

When('I create two instances', function (this: ScenarioContext) {
  const Class = this.require<new () => DoublerInstance>('cache-class');
  this.store('cache-instances', [new Class(), new Class()]);
});

When('I create an instance', function (this: ScenarioContext) {
  this.store('cache-instance', new (this.require<new () => DoublerInstance>('cache-class'))());
});

When(
  'I call the cached method on instance {int} with argument {int}',
  function (this: ScenarioContext, index: number, value: number) {
    const counter = this.require<Counter>('cache-counter');
    const before = counter.calls;
    const result = this.require<DoublerInstance[]>('cache-instances')[index - 1]?.double(value);
    const results = this.get<unknown[]>('cache-results') ?? [];
    this.store('cache-results', [...results, result]);
    this.store('cache-executed', counter.calls > before);
  },
);

When('I read the cached method on instances holding values 1 and 2', function (this: ScenarioContext) {
  const Class = this.require<new (value: number) => Valued>('cache-valued-class');
  const instances = [new Class(1), new Class(2)];
  this.store('cache-valued', instances);
  this.store('cache-read', instances.map((instance) => instance.read(0)));
});

When('I clear the cache of the first instance and change both instance values to 7', function (this: ScenarioContext) {
  const instances = this.require<Valued[]>('cache-valued');
  clearTtlCache(instances[0] as Valued, 'read');
  for (const instance of instances) instance.value = 7;
  this.store('cache-read', instances.map((instance) => instance.read(0)));
});

When('I call both cached methods', function (this: ScenarioContext) {
  callPair(this);
});

When('I call both cached methods again', function (this: ScenarioContext) {
  callPair(this);
});

When('I clear all caches', function (this: ScenarioContext) {
  const pair = this.require<Pair>('cache-pair');
  clearTtlCache(pair, 'first');
  clearTtlCache(pair, 'second');
});

When('I call the child method with argument {int}', function (this: ScenarioContext, value: number) {
  this.store('cache-result', this.require<ReturnType<typeof hierarchy>>('cache-hierarchy').child.compute(value));
});

When('I clear the cache of the plain method', async function (this: ScenarioContext) {
  this.store('error', await captureError(() => clearTtlCache(this.require<object>('cache-plain'), 'run')));
});

function callPair(world: ScenarioContext): void {
  const counter = world.require<Counter>('cache-counter');
  const pair = world.require<Pair>('cache-pair');
  const before = counter.calls;
  pair.first(1);
  pair.second(1);
  world.store('cache-pair-executed', counter.calls - before);
}

Then('the method should be executed', function (this: ScenarioContext) {
  assert.equal(this.require<boolean>('cache-executed'), true);
});

Then('the method should not be executed again', function (this: ScenarioContext) {
  assert.equal(this.require<boolean>('cache-executed'), false);
});

Then('both methods should be executed', function (this: ScenarioContext) {
  assert.equal(this.require<number>('cache-pair-executed'), 2);
});

Then('both methods should be executed again', function (this: ScenarioContext) {
  assert.equal(this.require<number>('cache-pair-executed'), 2);
});

Then('both instances should return the same result', function (this: ScenarioContext) {
  const results = this.require<unknown[]>('cache-results');
  assert.equal(results.length, 2);
  assert.equal(results[0], results[1]);
});

Then('the two instances should return {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(this.require<number[]>('cache-read').join(','), expected);
});

Then('the instances should return {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(this.require<number[]>('cache-read').join(','), expected);
});

Then('the child method result should be {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(this.require<string>('cache-result'), expected);
});

Then('the cached method should maintain identity consistency', function (this: ScenarioContext) {
  const instance = this.require<DoublerInstance>('cache-instance');
  const Class = this.require<new () => DoublerInstance>('cache-class');
  const method = Reflect.get(instance, 'double') as unknown;
  assert.equal(method, Reflect.get(instance, 'double'));
  assert.equal(method, Reflect.get(new Class(), 'double'));
  assert.equal((method as { name: string }).name, 'double');
});

@Injectable()
class Catalog {
  calls = 0;

  @Cacheable({ namespace: 'bdd:double', ttlSeconds: 30 })
  async double(value: number): Promise<number> {
    this.calls += 1;
    return value * 2;
  }

  @Cacheable({ namespace: 'bdd:short', ttlSeconds: 1 })
  async short(value: number): Promise<number> {
    this.calls += 1;
    return value * 2;
  }

  @Cacheable<[number, number]>({ namespace: 'bdd:keyed', ttlSeconds: 30, key: (first) => first })
  async keyed(first: number, second: number): Promise<number> {
    this.calls += 1;
    return first + second;
  }

  @Cacheable({ namespace: 'bdd:nullable', ttlSeconds: 30 })
  async nullable(_value: number): Promise<null> {
    this.calls += 1;
    return null;
  }

  @Cacheable({ namespace: 'bdd:nonnull', ttlSeconds: 30, cacheNull: false })
  async nonNull(_value: number): Promise<null> {
    this.calls += 1;
    return null;
  }

  @Cacheable({ namespace: 'bdd:fails', ttlSeconds: 30 })
  async fails(): Promise<number> {
    this.calls += 1;
    throw new Error('catalog failure');
  }

  @Cacheable<[number], number>({
    namespace: 'bdd:conditional',
    ttlSeconds: 30,
    condition: (value) => value > 0,
    unless: (result) => result > 100,
  })
  async conditional(value: number): Promise<number> {
    this.calls += 1;
    return value * 2;
  }

  @Cacheable({ namespace: 'bdd:slow', ttlSeconds: 30 })
  async slow(value: number): Promise<number> {
    this.calls += 1;
    await sleep(100);
    return value * 2;
  }

  @CachePut<[number, number]>({ namespace: 'bdd:double', ttlSeconds: 30, key: (value) => value })
  async put(_value: number, result: number): Promise<number> {
    return result;
  }

  @CacheEvict<[number]>({ namespace: 'bdd:double', key: (value) => value })
  async evict(_value: number): Promise<void> {
    return undefined;
  }

  @CacheEvict({ namespace: 'bdd:double', allEntries: true })
  async evictAll(): Promise<void> {
    return undefined;
  }

  @CacheEvict<[string]>({ namespace: 'bdd:double', pattern: (prefix) => `bdd:double:${prefix}*` })
  async evictMatching(_prefix: string): Promise<void> {
    return undefined;
  }

  @CacheEvict<[number]>({ namespace: 'bdd:double', key: (value) => value, beforeInvocation: true })
  async evictThenFail(_value: number): Promise<void> {
    throw new Error('evicted then failed');
  }
}

function catalogOf(world: ScenarioContext): Catalog {
  return world.require<Catalog>('catalog');
}

async function call(world: ScenarioContext, invoke: (catalog: Catalog) => Promise<unknown>): Promise<void> {
  const catalog = catalogOf(world);
  const before = catalog.calls;
  await attempt(world, () => invoke(catalog));
  world.store('executed', catalog.calls > before);
}

Given('a catalog service whose methods use the cache decorators', async function (this: ScenarioContext) {
  const app = await bootRedisApp(this, { providers: [Catalog] });
  this.store('catalog', app.get(Catalog));
});

When('I call the catalog method with argument {int}', async function (this: ScenarioContext, value: number) {
  await call(this, (catalog) => catalog.double(value));
});

When('I call the catalog method again with argument {int}', async function (this: ScenarioContext, value: number) {
  await call(this, (catalog) => catalog.double(value));
});

When('I call the catalog method with the text argument {string}', async function (this: ScenarioContext, value: string) {
  await call(this, (catalog) => catalog.double(value as unknown as number));
});

When('I call the short-lived catalog method with argument {int}', async function (this: ScenarioContext, value: number) {
  await call(this, (catalog) => catalog.short(value));
});

When('I call the keyed catalog method with the arguments {int} and {int}', async function (this: ScenarioContext, first: number, second: number) {
  await call(this, (catalog) => catalog.keyed(first, second));
});

When('I call the nullable catalog method with argument {int}', async function (this: ScenarioContext, value: number) {
  await call(this, (catalog) => catalog.nullable(value));
});

When('I call the non-null catalog method with argument {int}', async function (this: ScenarioContext, value: number) {
  await call(this, (catalog) => catalog.nonNull(value));
});

When('I call the failing catalog method', async function (this: ScenarioContext) {
  await call(this, (catalog) => catalog.fails());
});

When('I call the conditional catalog method with argument {int}', async function (this: ScenarioContext, value: number) {
  await call(this, (catalog) => catalog.conditional(value));
});

When('I evict the catalog entry for argument {int}', async function (this: ScenarioContext, value: number) {
  await catalogOf(this).evict(value);
});

When('I evict every catalog entry', async function (this: ScenarioContext) {
  await catalogOf(this).evictAll();
});

When('I evict the catalog entries matching the prefix {string}', async function (this: ScenarioContext, prefix: string) {
  await catalogOf(this).evictMatching(prefix);
});

When('I call the failing evicting catalog method for argument {int}', async function (this: ScenarioContext, value: number) {
  await attempt(this, () => catalogOf(this).evictThenFail(value));
});

When(
  'I put the catalog entry for argument {int} with the result {int}',
  async function (this: ScenarioContext, value: number, result: number) {
    await catalogOf(this).put(value, result);
  },
);

When(
  '{int} callers request the slow catalog method with argument {int} at once',
  async function (this: ScenarioContext, callers: number, value: number) {
    const catalog = catalogOf(this);
    this.store('concurrent', await Promise.all(Array.from({ length: callers }, () => catalog.slow(value))));
  },
);

When('I pause for {int} milliseconds', async function (this: ScenarioContext, milliseconds: number) {
  await sleep(milliseconds);
});

Then('the catalog method should be executed', function (this: ScenarioContext) {
  assert.equal(this.require<boolean>('executed'), true);
});

Then('the catalog method should be executed again', function (this: ScenarioContext) {
  assert.equal(this.require<boolean>('executed'), true);
});

Then('the catalog method should not be executed again', function (this: ScenarioContext) {
  assert.equal(this.require<boolean>('executed'), false);
});

Then('the catalog execution count should be {int}', function (this: ScenarioContext, expected: number) {
  assert.equal(catalogOf(this).calls, expected);
});

Then('the catalog result should be {int}', function (this: ScenarioContext, expected: number) {
  assert.equal(resultOf<number>(this), expected);
});

Then('the catalog result should be null', function (this: ScenarioContext) {
  assert.equal(resultOf<null>(this), null);
});

Then('the catalog call should fail with {string}', function (this: ScenarioContext, message: string) {
  const error = this.get<Error>('error');
  assert.ok(error instanceof Error, 'the catalog call did not fail');
  assert.equal(error.message, message);
});

Then('the catalog cache should hold {int} entries', async function (this: ScenarioContext, expected: number) {
  assert.equal((await redisOf(this).keys.keys('bdd:double:*')).length, expected);
});

Then('every concurrent caller should receive {int}', function (this: ScenarioContext, expected: number) {
  assert.deepEqual(this.require<number[]>('concurrent').every((value) => value === expected), true);
});

Then(
  'the cache key of {string} with the {word} argument {string} should be {string}',
  function (this: ScenarioContext, namespace: string, kind: string, argument: string, expected: string) {
    const parsers: Record<string, () => unknown> = {
      number: () => Number(argument),
      string: () => argument,
      boolean: () => argument === 'true',
      null: () => null,
    };
    const parse = parsers[kind];
    assert.ok(parse, `unknown argument kind ${kind}`);
    assert.equal(buildCacheKey(namespace, [parse()]), expected);
  },
);

Then(
  'the cache key of {string} with a string argument of 200 characters should end in a 16 character digest',
  function (this: ScenarioContext, namespace: string) {
    assert.match(buildCacheKey(namespace, ['x'.repeat(200)]), new RegExp(`^${namespace}:h-[0-9a-f]{16}$`));
  },
);

Then('two different long strings should produce two different keys', function (this: ScenarioContext) {
  assert.notEqual(buildCacheKey('blob', ['a'.repeat(200)]), buildCacheKey('blob', ['b'.repeat(200)]));
});

Then('the cache key of an object with its fields in two orders should be identical', function (this: ScenarioContext) {
  assert.equal(buildCacheKey('o', [{ a: 1, b: 2 }]), buildCacheKey('o', [{ b: 2, a: 1 }]));
});

Then('the cache key of a date should be its ISO time', function (this: ScenarioContext) {
  assert.equal(buildCacheKey('d', [new Date('2026-12-01T00:00:00.000Z')]), 'd:2026-12-01T00:00:00.000Z');
});

Then('a custom separator and part length are honoured', function (this: ScenarioContext) {
  assert.equal(buildCacheKey('n', ['a', 'b'], { separator: '|' }), 'n|a|b');
  assert.match(buildCacheKey('n', ['abcd'], { maxPartLength: 3 }), /^n:h-[0-9a-f]{16}$/);
});

When('I call a cached method on an instance created outside the Nest container', async function (this: ScenarioContext) {
  await attempt(this, () => new Catalog().double(1));
});

Then('the failure message should mention {string}', function (this: ScenarioContext, fragment: string) {
  const error = this.get<Error>('error');
  assert.ok(error instanceof Error && error.message.includes(fragment), `message was ${error?.message}`);
});

Then('decorating a property with Cacheable should fail with {string}', function (this: ScenarioContext, fragment: string) {
  const decorate = (): unknown => Cacheable()({}, 'property', { value: 42 });
  assert.throws(decorate, (error: unknown) => error instanceof TypeError && error.message.includes(fragment));
});

function cacheOf(world: ScenarioContext): CacheService {
  return world.require<CacheService>('cache');
}

Given(
  'a cache service with the prefix {string} and a default TTL of {int} seconds',
  async function (this: ScenarioContext, prefix: string, ttl: number) {
    const adapter = await connectAdapter(this, 'container');
    this.store('cache', new CacheService(adapter, { keyPrefix: prefix, defaultTtlSeconds: ttl }));
  },
);

Given(
  'a cache service with a jitter ratio of {float} and a default TTL of {int} seconds',
  async function (this: ScenarioContext, ratio: number, ttl: number) {
    const adapter = await connectAdapter(this, 'container');
    this.store('cache', new CacheService(adapter, { ttlJitterRatio: ratio, defaultTtlSeconds: ttl }));
  },
);

Given('a cache service over an unreachable Redis server that fails {word}', function (this: ScenarioContext, mode: string) {
  this.store('cache', new CacheService(unreachableAdapter(this), { failOpen: mode === 'open' }));
});

When(/^I set the cache entry "([^"]*)" to the JSON (.+) without a TTL$/, async function (this: ScenarioContext, key: string, json: string) {
  await cacheOf(this).set(key, JSON.parse(json), null);
});

When(
  /^I set the cache entry "([^"]*)" to the JSON ((?!.* without a TTL$).+)$/,
  async function (this: ScenarioContext, key: string, json: string) {
    await cacheOf(this).set(key, JSON.parse(json));
  },
);

Then(/^the cache entry "([^"]*)" should read back as (.+)$/, async function (this: ScenarioContext, key: string, json: string) {
  const value = await cacheOf(this).get(key);
  assert.equal(value === undefined ? 'undefined' : JSON.stringify(value), json);
});

Then(
  'the raw Redis key {string} should exist with a TTL between {int} and {int} seconds',
  async function (this: ScenarioContext, key: string, low: number, high: number) {
    const ttl = await redisOf(this).keys.ttl(key);
    assert.ok(ttl >= low && ttl <= high, `ttl ${ttl} is outside ${low}..${high}`);
  },
);

Then('the raw Redis key {string} should have no expiry', async function (this: ScenarioContext, key: string) {
  assert.equal(await redisOf(this).keys.ttl(key), -1);
});

Then('the raw Redis key {string} should not exist', async function (this: ScenarioContext, key: string) {
  assert.equal(await redisOf(this).keys.exists(key), 0);
});

When('the raw Redis key {string} holds the text {string}', async function (this: ScenarioContext, key: string, text: string) {
  await redisOf(this).strings.set(key, text);
});

Then('the cache should report that {string} exists', async function (this: ScenarioContext, key: string) {
  assert.equal(await cacheOf(this).exists(key), true);
});

Then('the cache should report that {string} does not exist', async function (this: ScenarioContext, key: string) {
  assert.equal(await cacheOf(this).exists(key), false);
});

Then('the cache entry {string} should not exist', async function (this: ScenarioContext, key: string) {
  assert.equal(await cacheOf(this).exists(key), false);
});

When('I delete the cache entry {string}', async function (this: ScenarioContext, key: string) {
  setResult(this, await cacheOf(this).delete(key));
});

When('I delete the cache entries matching {string}', async function (this: ScenarioContext, pattern: string) {
  setResult(this, await cacheOf(this).deleteByPattern(pattern));
});

Then('the cache delete should have removed {int} entries', function (this: ScenarioContext, expected: number) {
  assert.equal(resultOf<number>(this), expected);
});

When(
  'I get or set the cache entry {string} with a loader returning {int}',
  async function (this: ScenarioContext, key: string, value: number) {
    let runs = this.get<number>('loader-runs') ?? 0;
    const loaded = await cacheOf(this).getOrSet(key, () => {
      runs += 1;
      return value;
    });
    this.store('loader-runs', runs);
    setResult(this, loaded);
  },
);

When(
  'I get or set the cache entry {string} with a loader returning {int} that should not be cached',
  async function (this: ScenarioContext, key: string, value: number) {
    setResult(this, await cacheOf(this).getOrSet(key, () => value, { shouldCache: () => false }));
  },
);

Then('the cache loader should have run {int} times', function (this: ScenarioContext, expected: number) {
  assert.equal(this.require<number>('loader-runs'), expected);
});

Then('the loaded cache value should be {int}', function (this: ScenarioContext, expected: number) {
  assert.equal(resultOf<number>(this), expected);
});

When('I read and write the cache entry {string}', async function (this: ScenarioContext, key: string) {
  const cache = cacheOf(this);
  await attempt(this, async () => {
    await cache.set(key, { value: 1 });
    return cache.get(key);
  });
});

Then('the cache outcome should be {string}', function (this: ScenarioContext, expected: string) {
  const error = this.get<Error>('error');
  const outcome = error === undefined ? 'continues uncached' : error.constructor.name.startsWith('Cache') ? 'CacheError' : error.name;
  assert.equal(outcome, expected);
  if (error === undefined) assert.equal(resultOf<unknown>(this), undefined);
});
