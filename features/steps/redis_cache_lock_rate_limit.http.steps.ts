import assert from 'node:assert/strict';
import { lookup } from 'node:dns/promises';
import { Controller, Get } from '@nestjs/common';
import { Given, Then, When } from '@cucumber/cucumber';
import { RateLimit, RateLimitInterceptor, SkipRateLimit, perMinute, perSecond } from '@archinest/redis';
import type { RateLimitInterceptorOptions } from '@archinest/redis';
import { bootRedisApp } from '../support/redis-nest.js';
import type { ScenarioContext } from '../support/world.js';

@Controller('things')
@RateLimit(perMinute(3))
class ThingsController {
  @Get('open')
  open(): { ok: true } {
    return { ok: true };
  }

  @Get('strict')
  @RateLimit(perMinute(1), { scope: 'strict' })
  strict(): { ok: true } {
    return { ok: true };
  }

  @Get('free')
  @SkipRateLimit()
  free(): { ok: true } {
    return { ok: true };
  }

  @Get('keyed')
  @RateLimit(perMinute(1), { identify: (request) => String(request.headers['x-api-key']) })
  keyed(): { ok: true } {
    return { ok: true };
  }

  @Get('costly')
  @RateLimit(perMinute(5), { cost: 3 })
  costly(): { ok: true } {
    return { ok: true };
  }

  @Get('stacked')
  @RateLimit([perSecond(100), perMinute(2)])
  stacked(): { ok: true } {
    return { ok: true };
  }
}

@Controller('plain')
class PlainController {
  @Get()
  plain(): { ok: true } {
    return { ok: true };
  }

  @Get('health')
  health(): { ok: true } {
    return { ok: true };
  }
}

async function localProxies(): Promise<string[]> {
  const resolved = await lookup('localhost', { all: true });
  const addresses = resolved.map((entry) => entry.address);
  return [...addresses, ...addresses.map((address) => `::ffff:${address}`)];
}

async function boot(world: ScenarioContext, rateLimit: RateLimitInterceptorOptions, plainOnly: boolean): Promise<void> {
  const app = await bootRedisApp(world, {
    http: true,
    redis: { rateLimit },
    controllers: plainOnly ? [PlainController] : [ThingsController, PlainController],
    configure: (instance) => instance.useGlobalInterceptors(instance.get(RateLimitInterceptor)),
  });
  world.store('base', await app.getUrl());
}

async function request(world: ScenarioContext, path: string, headers: Record<string, string> = {}): Promise<Response> {
  const response = await fetch(`${world.require<string>('base')}${path}`, { headers });
  world.store('response', response);
  return response;
}

function statuses(text: string): number[] {
  return text.split(',').map((status) => Number(status.trim()));
}

async function sequence(world: ScenarioContext, path: string, count: number): Promise<number[]> {
  const seen: number[] = [];
  for (let index = 0; index < count; index += 1) seen.push((await request(world, path)).status);
  return seen;
}

Given('an HTTP application with rate limited routes', async function (this: ScenarioContext) {
  await boot(this, { trustedProxies: await localProxies() }, false);
});

Given(
  'an HTTP application with the default window {int} calls per minute, the skipped path {string} and no headers',
  async function (this: ScenarioContext, calls: number, skipped: string) {
    await boot(this, { defaultWindows: [perMinute(calls)], skipPaths: [skipped], headers: false }, true);
  },
);

When('I request {string} {int} times', async function (this: ScenarioContext, path: string, count: number) {
  await sequence(this, path, count);
});

Then(
  'the last response should be {int} with the rate limit headers limit {int} and remaining {int}',
  function (this: ScenarioContext, status: number, limit: number, remaining: number) {
    const response = this.require<Response>('response');
    assert.equal(response.status, status);
    assert.equal(response.headers.get('x-ratelimit-limit'), String(limit));
    assert.equal(response.headers.get('x-ratelimit-remaining'), String(remaining));
    assert.ok(Number(response.headers.get('x-ratelimit-reset')) > 0);
    assert.equal(response.headers.get('retry-after'), null);
  },
);

Then(
  'the last response should be {int} with the code {string} and a Retry-After header',
  async function (this: ScenarioContext, status: number, code: string) {
    const response = this.require<Response>('response');
    assert.equal(response.status, status);
    assert.equal(response.headers.get('retry-after'), '60');
    assert.equal(response.headers.get('x-ratelimit-remaining'), '0');
    const body = (await response.json()) as { code: string; details: { limit: number } };
    assert.equal(body.code, code);
    assert.equal(body.details.limit, 3);
  },
);

Then('requesting {string} {int} times should answer {string}', async function (this: ScenarioContext, path: string, count: number, expected: string) {
  assert.deepEqual(await sequence(this, path, count), statuses(expected));
});

Then(
  'requesting {string} {int} times should answer {string} without rate limit headers',
  async function (this: ScenarioContext, path: string, count: number, expected: string) {
    assert.deepEqual(await sequence(this, path, count), statuses(expected));
    assert.equal(this.require<Response>('response').headers.get('x-ratelimit-limit'), null);
  },
);

Then('requesting {string} {int} times should always answer {int}', async function (this: ScenarioContext, path: string, count: number, status: number) {
  assert.deepEqual(await sequence(this, path, count), Array.from({ length: count }, () => status));
});

Then('requesting {string} with the keys {string} should answer {string}', async function (this: ScenarioContext, path: string, keys: string, expected: string) {
  const seen: number[] = [];
  for (const key of keys.split(',')) seen.push((await request(this, path, { 'x-api-key': key })).status);
  assert.deepEqual(seen, statuses(expected));
});

Then(
  'requesting {string} with the forwarded addresses {string} should count them separately',
  async function (this: ScenarioContext, path: string, addresses: string) {
    const [first = '', second = ''] = addresses.split(',');
    const from = async (address: string): Promise<number> => (await request(this, path, { 'x-forwarded-for': address })).status;
    assert.deepEqual([await from(first), await from(first), await from(first)], [200, 200, 200]);
    assert.equal(await from(second), 200);
    assert.equal(await from(first), 429);
  },
);

Then('the last response should carry no rate limit headers', function (this: ScenarioContext) {
  const { headers } = this.require<Response>('response');
  assert.equal(headers.get('x-ratelimit-limit'), null);
  assert.equal(headers.get('x-ratelimit-remaining'), null);
});
