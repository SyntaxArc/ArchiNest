import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { DeadlineExceededError, Timeout } from '@archinest/core';
import { captureError, sleep } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';

interface Slow {
  slowFunction(first?: number, second?: number): Promise<string>;
}

function build(world: ScenarioContext, limit: number, behavior: () => Promise<void>): void {
  class Target implements Slow {
    @Timeout(limit)
    async slowFunction(first = 0, second = 0): Promise<string> {
      await behavior();
      return first === 0 && second === 0 ? 'done' : `done:${first + second}`;
    }
  }
  world.store('timeout-limit', limit);
  world.store('timeout-target', new Target());
}

Given(
  'a timeout-decorated function that sleeps {float} seconds with a {float} second limit',
  function (this: ScenarioContext, seconds: number, limit: number) {
    build(this, limit, async () => {
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000).unref());
    });
  },
);

Given('a timeout-decorated function that raises ValueError with a {float} second limit', function (this: ScenarioContext, limit: number) {
  build(this, limit, async () => {
    await sleep(1);
    throw new RangeError('boom');
  });
});

async function call(world: ScenarioContext, first?: number, second?: number): Promise<void> {
  const target = world.require<Slow>('timeout-target');
  const limit = world.require<number>('timeout-limit') * 1000;
  const originalSet = globalThis.setTimeout;
  const originalClear = globalThis.clearTimeout;
  const pending = new Set<unknown>();
  globalThis.setTimeout = ((handler: () => void, delay?: number) => {
    const timer = originalSet(handler, delay);
    if (delay === limit) pending.add(timer);
    return timer;
  }) as typeof setTimeout;
  globalThis.clearTimeout = ((timer: NodeJS.Timeout) => {
    pending.delete(timer);
    originalClear(timer);
  }) as typeof clearTimeout;
  const start = performance.now();
  try {
    const invocation = target.slowFunction(first, second);
    globalThis.setTimeout = originalSet;
    world.store('timeout-error', await captureError(async () => world.store('timeout-result', await invocation)));
  } finally {
    globalThis.setTimeout = originalSet;
    globalThis.clearTimeout = originalClear;
  }
  world.store('timeout-elapsed', (performance.now() - start) / 1000);
  world.store('timeout-pending', pending.size);
}

When('the timeout-decorated function is called', async function (this: ScenarioContext) {
  await call(this);
});

When(
  'the timeout-decorated function is called with arguments {int} and {int}',
  async function (this: ScenarioContext, first: number, second: number) {
    await call(this, first, second);
  },
);

Then('the timeout-decorated function returns {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(this.get('timeout-error'), undefined);
  assert.equal(this.get('timeout-result'), expected);
});

Then('no timeout alarm remains pending', function (this: ScenarioContext) {
  assert.equal(this.require<number>('timeout-pending'), 0);
});

Then('the timeout-decorated function raises DeadlineExceededError', function (this: ScenarioContext) {
  assert.ok(this.get('timeout-error') instanceof DeadlineExceededError);
});

Then('the timeout-decorated function raises ValueError', function (this: ScenarioContext) {
  assert.ok(this.get('timeout-error') instanceof RangeError);
});

Then('the timeout error names operation {string}', function (this: ScenarioContext, operation: string) {
  assert.equal(this.require<DeadlineExceededError>('timeout-error').details?.['operation'], operation);
});

Then('the timeout error has code {string}', function (this: ScenarioContext, code: string) {
  assert.equal(this.require<DeadlineExceededError>('timeout-error').code, code);
});

Then('the timeout error carries timeout {float}', function (this: ScenarioContext, seconds: number) {
  assert.equal(this.require<DeadlineExceededError>('timeout-error').details?.['timeout'], seconds);
});

Then('the timeout-decorated function was interrupted before {float} seconds', function (this: ScenarioContext, seconds: number) {
  assert.ok(this.require<number>('timeout-elapsed') < seconds);
});

Then('the timeout-decorated function keeps its name {string}', function (this: ScenarioContext, name: string) {
  assert.equal(this.require<Slow>('timeout-target').slowFunction.name, name);
});
