import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { clearTtlCache } from '@archinest/core';
import { doublerClass, hierarchy, pairClass, valuedClass } from '../support/cache-fixtures.js';
import type { Counter, DoublerInstance, Pair, Valued } from '../support/cache-fixtures.js';
import { captureError } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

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
