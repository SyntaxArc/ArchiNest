import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import type { IncrExOptions, IncrExResult } from '@archinest/redis';
import { attempt, redisOf, resultOf, setResult } from '../support/redis-context.js';
import type { ScenarioContext } from '../support/world.js';

async function collect(source: AsyncIterable<string>): Promise<string[]> {
  const items: string[] = [];
  for await (const item of source) items.push(item);
  return items;
}

When('I find keys matching {string} in {word}', async function (this: ScenarioContext, pattern: string, _kind: string) {
  setResult(this, await redisOf(this).keys.keys(pattern));
});

Then('the found keys should include {string} and {string}', function (this: ScenarioContext, first: string, second: string) {
  const found = resultOf<string[]>(this);
  assert.ok(found.includes(first) && found.includes(second), `found ${found.join(',')}`);
});

When('I scan keys matching {string} in {word}', async function (this: ScenarioContext, pattern: string, _kind: string) {
  this.store('scanned', await collect(redisOf(this).keys.scanIter({ match: pattern })));
});

Then('the scanned keys should include {string} and {string}', function (this: ScenarioContext, first: string, second: string) {
  const scanned = this.require<string[]>('scanned');
  assert.ok(scanned.includes(first) && scanned.includes(second), `scanned ${scanned.join(',')}`);
});

When('I store {int} numbered keys with the prefix {string} in {word}', async function (this: ScenarioContext, count: number, prefix: string, _kind: string) {
  const mapping = Object.fromEntries(Array.from({ length: count }, (_, index) => [`${prefix}:${String(index).padStart(2, '0')}`, '1']));
  await redisOf(this).strings.mset(mapping);
});

When(
  'I scan keys matching {string} page by page with a count of {int} in {word}',
  async function (this: ScenarioContext, pattern: string, count: number, _kind: string) {
    const redis = redisOf(this);
    const seen = new Set<string>();
    let cursor = '0';
    do {
      const page = await redis.keys.scan(cursor, { match: pattern, count });
      for (const item of page.items) seen.add(item);
      cursor = page.cursor;
    } while (cursor !== '0');
    this.store('scanned', [...seen]);
  },
);

When(
  'I iterate keys matching {string} with a count of {int} in {word}',
  async function (this: ScenarioContext, pattern: string, count: number, _kind: string) {
    this.store('scanned', await collect(redisOf(this).keys.scanIter({ match: pattern, count })));
  },
);

When('I iterate keys of type {string} in {word}', async function (this: ScenarioContext, type: string, _kind: string) {
  this.store('scanned', await collect(redisOf(this).keys.scanIter({ type })));
});

Then('the scanned keys should number {int}', function (this: ScenarioContext, expected: number) {
  assert.equal(this.require<string[]>('scanned').length, expected);
});

Then('the scanned keys should be exactly {string}', function (this: ScenarioContext, expected: string) {
  assert.deepEqual(this.require<string[]>('scanned'), [expected]);
});

When('I delete every key matching {string} while iterating in {word}', async function (this: ScenarioContext, pattern: string, _kind: string) {
  const redis = redisOf(this);
  const seen: string[] = [];
  for await (const key of redis.keys.scanIter({ match: pattern, count: 7 })) {
    seen.push(key);
    await redis.keys.delete(key);
  }
  this.store('scanned', seen);
});

Then('no key should match {string} in {word}', async function (this: ScenarioContext, pattern: string, _kind: string) {
  assert.deepEqual(await redisOf(this).keys.keys(pattern), []);
});

When('I delete the key {string} only if it equals {string} in {word}', async function (this: ScenarioContext, key: string, value: string, _kind: string) {
  setResult(this, await redisOf(this).keys.deleteIfEquals(key, value));
});

When(
  'I extend the key {string} to {int} milliseconds only if it equals {string} in {word}',
  async function (this: ScenarioContext, key: string, milliseconds: number, value: string, _kind: string) {
    setResult(this, await redisOf(this).keys.pexpireIfEquals(key, value, milliseconds));
  },
);

Then('the conditional key change should be applied', function (this: ScenarioContext) {
  assert.equal(resultOf<boolean>(this), true);
});

Then('the conditional key change should not be applied', function (this: ScenarioContext) {
  assert.equal(resultOf<boolean>(this), false);
});

async function increx(world: ScenarioContext, key: string, options: IncrExOptions): Promise<void> {
  setResult(world, await redisOf(world).strings.increx(key, options));
}

When(
  'I increx key {string} by {int} with upper bound {int} and expiry {int} seconds in {word}',
  async function (this: ScenarioContext, key: string, step: number, bound: number, seconds: number, _kind: string) {
    await increx(this, key, { byInt: step, uBound: bound, ex: seconds });
  },
);

When(
  'I increx key {string} by {int} with upper bound {int} saturating in {word}',
  async function (this: ScenarioContext, key: string, step: number, bound: number, _kind: string) {
    await increx(this, key, { byInt: step, uBound: bound, saturate: true });
  },
);

When(
  'I increx key {string} by {int} with lower bound {int} saturating in {word}',
  async function (this: ScenarioContext, key: string, step: number, bound: number, _kind: string) {
    await increx(this, key, { byInt: step, lBound: bound, saturate: true });
  },
);

When(
  'I increx key {string} by {int} with upper bound {int} in {word}',
  async function (this: ScenarioContext, key: string, step: number, bound: number, _kind: string) {
    await increx(this, key, { byInt: step, uBound: bound });
  },
);

When('I increx key {string} by the fraction {float} in {word}', async function (this: ScenarioContext, key: string, step: number, _kind: string) {
  await increx(this, key, { byFloat: step });
});

When('I increx key {string} with both an integer and a fractional step in {word}', async function (this: ScenarioContext, key: string, _kind: string) {
  await attempt(this, () => redisOf(this).strings.increx(key, { byInt: 1, byFloat: 1 }));
});

When('I increx key {string} with both expiry options in {word}', async function (this: ScenarioContext, key: string, _kind: string) {
  await attempt(this, () => redisOf(this).strings.increx(key, { ex: 1, px: 1 }));
});

Then('the increx counter should be {float}', function (this: ScenarioContext, expected: number) {
  assert.equal(resultOf<IncrExResult>(this)[0], expected);
});

Then('the increx applied increment should be {int}', function (this: ScenarioContext, expected: number) {
  assert.equal(resultOf<IncrExResult>(this)[1], expected);
});
