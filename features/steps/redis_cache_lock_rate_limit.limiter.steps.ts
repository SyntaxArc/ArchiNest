import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { RateLimiter, perDay, perHour, perMinute, perSecond, rateLimitWindow } from '@archinest/redis';
import type { RateLimitResult, RateLimitWindow, RateLimitWindowInput } from '@archinest/redis';
import { bootRedisApp } from '../support/redis-nest.js';
import { attempt, redisOf, resultOf, unreachableAdapter } from '../support/redis-context.js';
import type { ScenarioContext } from '../support/world.js';

function limiterOf(world: ScenarioContext): RateLimiter {
  return world.require<RateLimiter>('limiter');
}

function lastResult(world: ScenarioContext): RateLimitResult {
  return resultOf<RateLimitResult>(world);
}

async function consume(
  world: ScenarioContext,
  identifier: string,
  windows: RateLimitWindow | RateLimitWindow[],
  options: { scope?: string; cost?: number } = {},
  times = 1,
): Promise<void> {
  const results: RateLimitResult[] = [];
  await attempt(world, async () => {
    for (let index = 0; index < times; index += 1) results.push(await limiterOf(world).consume(identifier, windows, options));
    return results.at(-1);
  });
  world.store('results', results);
}

Given('a rate limiter service', async function (this: ScenarioContext) {
  const app = await bootRedisApp(this);
  this.store('limiter', app.get(RateLimiter));
});

Given('a rate limiter over an unreachable Redis server that fails {word}', function (this: ScenarioContext, mode: string) {
  this.store('limiter', new RateLimiter(unreachableAdapter(this), { failClosed: mode === 'closed' }));
});

Then(
  'the window of {int} calls with {string} should last {int} milliseconds',
  function (this: ScenarioContext, calls: number, components: string, milliseconds: number) {
    const tokens = components.split(' ');
    const input: Record<string, number> = { calls };
    for (let index = 0; index < tokens.length; index += 2) input[tokens[index] as string] = Number(tokens[index + 1]);
    const window = rateLimitWindow(input as RateLimitWindowInput);
    assert.deepEqual(window, { limit: calls, windowMs: milliseconds });
  },
);

Then(
  'the shorthand windows for {int} calls should last {int}, {int}, {int} and {int} milliseconds',
  function (this: ScenarioContext, calls: number, second: number, minute: number, hour: number, day: number) {
    const windows = [perSecond(calls), perMinute(calls), perHour(calls), perDay(calls)];
    assert.deepEqual(windows.map((window) => window.windowMs), [second, minute, hour, day]);
    assert.ok(windows.every((window) => window.limit === calls));
  },
);

When(/^I build a rate limit window with (.+)$/, async function (this: ScenarioContext, kind: string) {
  const inputs: Record<string, RateLimitWindowInput> = {
    'zero calls': { calls: 0, seconds: 1 },
    'a fractional count': { calls: 1.5, seconds: 1 },
    'a negative duration': { calls: 1, seconds: -1 },
    'no duration at all': { calls: 1 },
  };
  const input = inputs[kind];
  assert.ok(input, `unknown window input ${kind}`);
  await attempt(this, async () => rateLimitWindow(input));
});

When(
  '{string} consumes a window of {int} calls per minute {int} times',
  async function (this: ScenarioContext, identifier: string, calls: number, times: number) {
    await consume(this, identifier, perMinute(calls), {}, times);
  },
);

When('{string} consumes a window of {int} calls per minute', async function (this: ScenarioContext, identifier: string, calls: number) {
  await consume(this, identifier, perMinute(calls));
});

When(
  '{string} consumes a window of {int} calls per minute in the scope {string}',
  async function (this: ScenarioContext, identifier: string, calls: number, scope: string) {
    await consume(this, identifier, perMinute(calls), { scope });
  },
);

When(
  '{string} consumes a window of {int} calls per minute with a cost of {int}',
  async function (this: ScenarioContext, identifier: string, calls: number, cost: number) {
    await consume(this, identifier, perMinute(calls), { cost });
  },
);

When(
  '{string} consumes a window of {int} calls per {int} milliseconds',
  async function (this: ScenarioContext, identifier: string, calls: number, milliseconds: number) {
    await consume(this, identifier, rateLimitWindow({ calls, milliseconds }));
  },
);

When(
  '{string} consumes the windows {int} calls per second and {int} calls per minute',
  async function (this: ScenarioContext, identifier: string, perSec: number, perMin: number) {
    await consume(this, identifier, [perSecond(perSec), perMinute(perMin)]);
  },
);

When('{string} consumes no windows', async function (this: ScenarioContext, identifier: string) {
  await consume(this, identifier, []);
});

Then('every consumption should be allowed', function (this: ScenarioContext) {
  assert.ok(this.require<RateLimitResult[]>('results').every((result) => result.allowed));
});

Then('the last consumption should report {int} remaining', function (this: ScenarioContext, remaining: number) {
  assert.equal(lastResult(this).remaining, remaining);
});

Then('the consumption should be rejected', function (this: ScenarioContext) {
  assert.equal(lastResult(this).allowed, false);
});

Then('the consumption should be allowed', function (this: ScenarioContext) {
  assert.equal(lastResult(this).allowed, true);
});

Then('the consumption should be allowed with {int} remaining', function (this: ScenarioContext, remaining: number) {
  assert.equal(lastResult(this).allowed, true);
  assert.equal(lastResult(this).remaining, remaining);
});

Then('the rejection should advise a retry within {int} seconds', function (this: ScenarioContext, seconds: number) {
  const { retryAfterSeconds } = lastResult(this);
  assert.ok(retryAfterSeconds >= 1 && retryAfterSeconds <= seconds, `retry after ${retryAfterSeconds}`);
});

Then('the rejection should come from the window of {int} calls', function (this: ScenarioContext, limit: number) {
  assert.equal(lastResult(this).limit, limit);
});

Then(
  'the peeked count for {string} in a window of {int} calls per minute should be {int}',
  async function (this: ScenarioContext, identifier: string, calls: number, expected: number) {
    assert.equal(await limiterOf(this).peek(identifier, perMinute(calls)), expected);
  },
);

When('I reset {string} for a window of {int} calls per minute', async function (this: ScenarioContext, identifier: string, calls: number) {
  await limiterOf(this).reset(identifier, perMinute(calls));
  assert.equal(await redisOf(this).keys.exists(limiterOf(this).keyFor(identifier, perMinute(calls))), 0);
});

Then('the rate limit key for {string} should be {string}', function (this: ScenarioContext, identifier: string, expected: string) {
  assert.equal(limiterOf(this).keyFor(identifier, perMinute(5)), expected);
});

Then('the rate limit outcome should be {string}', function (this: ScenarioContext, expected: string) {
  const error = this.get<Error>('error');
  const outcome = error === undefined ? (lastResult(this).allowed ? 'allowed' : 'rejected') : error.constructor.name.startsWith('Cache') ? 'CacheError' : error.name;
  assert.equal(outcome, expected);
});
