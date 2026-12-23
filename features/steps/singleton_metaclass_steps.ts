import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { Singleton } from '@archinest/core';
import type { ScenarioContext } from '../scenario_context.js';

interface Instance {
  value: number | undefined;
  inner?: object;
}

type InstanceClass = new (value?: number) => Instance;

function makeClass(calls: { count: number }): InstanceClass {
  @Singleton()
  class Counted {
    constructor(readonly value?: number) {
      calls.count += 1;
    }
  }
  return Counted as InstanceClass;
}

function prepare(world: ScenarioContext): void {
  const calls = { count: 0 };
  world.store('singleton-calls', calls);
  world.store('singleton-class', makeClass(calls));
}

Given('a class using the Singleton metaclass', function (this: ScenarioContext) {
  prepare(this);
});

Given('a class using the singleton decorator', function (this: ScenarioContext) {
  prepare(this);
});

Given('two classes using the Singleton metaclass', function (this: ScenarioContext) {
  const calls = { count: 0 };
  this.store('singleton-class', makeClass(calls));
  this.store('singleton-other', makeClass(calls));
});

Given('a subclass of that singleton class', function (this: ScenarioContext) {
  const Parent = this.require<InstanceClass>('singleton-class');
  this.store('singleton-other', class Child extends Parent {});
});

Given('a singleton class whose constructor creates another singleton', function (this: ScenarioContext) {
  const Inner = makeClass({ count: 0 });
  @Singleton()
  class Outer {
    readonly inner = new Inner();
  }
  this.store('singleton-other', Inner);
  this.store('singleton-class', Outer);
});

Given('a singleton class keyed by its value', function (this: ScenarioContext) {
  @Singleton()
  class Keyed {
    constructor(readonly value: number) {}

    static singletonKey(value: unknown): unknown {
      return value;
    }
  }
  this.store('singleton-class', Keyed);
});

When('the singleton class is instantiated twice', function (this: ScenarioContext) {
  const Target = this.require<InstanceClass>('singleton-class');
  this.store('singleton-instances', [new Target(), new Target()]);
});

When(
  'the singleton class is instantiated with value {int} and then with value {int}',
  function (this: ScenarioContext, first: number, second: number) {
    const Target = this.require<InstanceClass>('singleton-class');
    this.store('singleton-instances', [new Target(first), new Target(second)]);
  },
);

When(
  'the singleton class is instantiated with values {int}, {int} and {int}',
  function (this: ScenarioContext, first: number, second: number, third: number) {
    const Target = this.require<InstanceClass>('singleton-class');
    this.store('singleton-instances', [new Target(first), new Target(second), new Target(third)]);
  },
);

function instantiateBoth(world: ScenarioContext): void {
  const First = world.require<InstanceClass>('singleton-class');
  const Second = world.require<InstanceClass>('singleton-other');
  world.store('singleton-instances', [new First(), new Second()]);
}

When('each singleton class is instantiated', function (this: ScenarioContext) {
  instantiateBoth(this);
});

When('the singleton class and its subclass are instantiated', function (this: ScenarioContext) {
  instantiateBoth(this);
});

When('the outer singleton class is instantiated', function (this: ScenarioContext) {
  const Outer = this.require<InstanceClass>('singleton-class');
  this.store('singleton-instances', [new Outer()]);
});

function instances(world: ScenarioContext): Instance[] {
  return world.require<Instance[]>('singleton-instances');
}

Then('both singleton instances are the same object', function (this: ScenarioContext) {
  assert.equal(instances(this)[0], instances(this)[1]);
});

Then('the two singleton instances are different objects', function (this: ScenarioContext) {
  assert.notEqual(instances(this)[0], instances(this)[1]);
});

Then('the first and third singleton instances are the same object', function (this: ScenarioContext) {
  assert.equal(instances(this)[0], instances(this)[2]);
});

Then('the first and second singleton instances are different objects', function (this: ScenarioContext) {
  assert.notEqual(instances(this)[0], instances(this)[1]);
});

Then('the singleton constructor ran {int} times', function (this: ScenarioContext, count: number) {
  assert.equal(this.require<{ count: number }>('singleton-calls').count, count);
});

Then('the singleton instance value is {int}', function (this: ScenarioContext, value: number) {
  assert.equal(instances(this)[0]?.value, value);
});

Then('the singleton instances are instances of the decorated class', function (this: ScenarioContext) {
  const Target = this.require<InstanceClass>('singleton-class');
  for (const instance of instances(this)) assert.ok(instance instanceof Target);
});

Then('the inner singleton instance was created', function (this: ScenarioContext) {
  const Inner = this.require<InstanceClass>('singleton-other');
  assert.equal(instances(this)[0]?.inner, new Inner());
});
