import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { InvalidArgumentError, ResourceExhaustedError, Retry } from '@archinest/core';
import type { ErrorType, RetryOptions } from '@archinest/core';
import { captureError } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';

class ValueError extends Error {}
class KeyError extends Error {}

const ERRORS: Record<string, new (message: string) => Error> = { ValueError, KeyError };

interface Flaky {
  calls: number;
  flakyFunction(first?: number, second?: number): Promise<string>;
}

function options(world: ScenarioContext): RetryOptions {
  return world.require<RetryOptions>('retry-options');
}

function extend(world: ScenarioContext, extra: RetryOptions): void {
  world.store('retry-options', { ...options(world), ...extra });
}

function errorType(name: string): ErrorType {
  return ERRORS[name] as ErrorType;
}

Given('a retry config with maxRetries {int} and delay {float}', function (this: ScenarioContext, maxRetries: number, delay: number) {
  this.store('retry-options', { maxRetries, delay });
});

Given('a retry backoff of {float}', function (this: ScenarioContext, backoff: number) {
  extend(this, { backoff });
});

Given('a retry resource type {string}', function (this: ScenarioContext, resourceType: string) {
  extend(this, { resourceType });
});

Given('a retry config retrying only on {word}', function (this: ScenarioContext, name: string) {
  extend(this, { retryOn: [errorType(name)] });
});

Given('a retry config ignoring {word}', function (this: ScenarioContext, name: string) {
  extend(this, { ignore: [errorType(name)] });
});

Given(
  'a retry-decorated function that raises {word} on the first {int} calls',
  function (this: ScenarioContext, name: string, failures: number) {
    const Raised = ERRORS[name] as new (message: string) => Error;
    class Target implements Flaky {
      calls = 0;

      @Retry(options(this))
      async flakyFunction(first = 0, second = 0): Promise<string> {
        this.calls += 1;
        await Promise.resolve();
        if (this.calls <= failures) throw new Raised('transient failure');
        return first === 0 && second === 0 ? 'ok' : `ok:${first + second}`;
      }
    }
    this.store('retry-target', new Target());
  },
);

When('the retry decorator is applied', async function (this: ScenarioContext) {
  const applied = options(this);
  this.store('retry-error', await captureError(() => Retry(applied)));
});

async function call(world: ScenarioContext, first?: number, second?: number): Promise<void> {
  const target = world.require<Flaky>('retry-target');
  const start = performance.now();
  world.store('retry-result', undefined);
  world.store(
    'retry-error',
    await captureError(async () => world.store('retry-result', await target.flakyFunction(first, second))),
  );
  world.store('retry-elapsed', (performance.now() - start) / 1000);
}

When('the retry-decorated function is called', async function (this: ScenarioContext) {
  await call(this);
});

When(
  'the retry-decorated function is called with arguments {int} and {int}',
  async function (this: ScenarioContext, first: number, second: number) {
    await call(this, first, second);
  },
);

Then('the retry decorator is rejected with InvalidArgumentError', function (this: ScenarioContext) {
  assert.ok(this.get('retry-error') instanceof InvalidArgumentError);
});

Then('the retry-decorated function returns {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(this.get('retry-error'), undefined);
  assert.equal(this.get('retry-result'), expected);
});

Then('the retry-decorated function raises ResourceExhaustedError', function (this: ScenarioContext) {
  assert.ok(this.get('retry-error') instanceof ResourceExhaustedError);
});

Then('the retry-decorated function raises built-in error {word}', function (this: ScenarioContext, name: string) {
  assert.equal(this.require<Error>('retry-error').constructor, ERRORS[name]);
});

Then('the retry-decorated function was invoked {int} times', function (this: ScenarioContext, count: number) {
  assert.equal(this.require<Flaky>('retry-target').calls, count);
});

Then('the retry error carries resource type {string}', function (this: ScenarioContext, resourceType: string) {
  assert.equal(this.require<ResourceExhaustedError>('retry-error').details?.['resourceType'], resourceType);
});

Then('the retry elapsed time is at least {float} seconds', function (this: ScenarioContext, seconds: number) {
  const elapsed = this.require<number>('retry-elapsed');
  assert.ok(elapsed >= seconds - 0.005, `elapsed ${elapsed}`);
});

Then('the retry elapsed time is below {float} seconds', function (this: ScenarioContext, seconds: number) {
  const elapsed = this.require<number>('retry-elapsed');
  assert.ok(elapsed < seconds, `elapsed ${elapsed}`);
});

Then('the retry-decorated function keeps its name {string}', function (this: ScenarioContext, name: string) {
  assert.equal(this.require<Flaky>('retry-target').flakyFunction.name, name);
});

Then('the retry error is chained from the last {word} raised by the function', function (this: ScenarioContext, name: string) {
  const cause = this.require<ResourceExhaustedError>('retry-error').cause as Error;
  assert.equal(cause.constructor, ERRORS[name]);
});
