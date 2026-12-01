import assert from 'node:assert/strict';
import { Injectable } from '@nestjs/common';
import { Given, Then, When } from '@cucumber/cucumber';
import { CacheEvict, CachePut, Cacheable, buildCacheKey } from '@archinest/redis';
import { bootRedisApp } from '../support/redis-nest.js';
import { attempt, redisOf, resultOf } from '../support/redis-context.js';
import { sleep } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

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
