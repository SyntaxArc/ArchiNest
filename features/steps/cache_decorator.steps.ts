import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { TtlCache, clearTtlCache, ttlCacheSize } from '@archinest/core';
import {
  asyncDoubler,
  asyncFailing,
  doubler,
  failing,
  lister,
  nothing,
  summing,
  variadic,
} from '../support/cache-fixtures.js';
import type { CachedSubject, Counter } from '../support/cache-fixtures.js';
import { captureError, sleep } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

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
