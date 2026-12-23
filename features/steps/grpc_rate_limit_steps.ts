import assert from 'node:assert/strict';
import { buildConfig, InvalidArgumentError, JwtUtils, RateLimitUtils, RedisConfigSection } from '@archinest/core';
import type { RateLimitWindowInput } from '@archinest/core';
import { GrpcRateLimit, GrpcServerInterceptor, InMemoryRateLimitStore, parsePeer, redisRateLimitStore } from '@archinest/grpc';
import type { CreateGrpcAppOptions, GrpcCall, RateLimitStore } from '@archinest/grpc';
import { RedisAdapter } from '@archinest/redis';
import { Given, Then, When } from '@cucumber/cucumber';
import { status } from '@grpc/grpc-js';
import type { CallHandler } from '@nestjs/common';
import type { Observable } from 'rxjs';
import { captureError, sleep } from '../test_helpers.js';
import { GrpcTestConfig, invoke, startGrpcServer, UNARY_PATH } from '../test_grpc.js';
import type { TestServer } from '../test_grpc.js';
import { containerConfig } from './redis_adapter_steps.js';
import type { ScenarioContext } from '../scenario_context.js';

const SECRET = 'grpc-rate-limit-secret-key-32-characters';
const PREFIX = 'grpc-test';

interface Limiter {
  config: GrpcTestConfig;
  windows: RateLimitWindowInput[];
  store: RateLimitStore;
  trusted: string[];
  extra: Partial<NonNullable<CreateGrpcAppOptions['rateLimit']>>;
}

class PassThrough extends GrpcServerInterceptor {
  protected interceptCall(_call: GrpcCall, next: CallHandler): Observable<unknown> {
    return next.handle();
  }
}

class BackendDown extends Error {}

function createLimiter(world: ScenarioContext, windows: RateLimitWindowInput[]): Limiter {
  const config = buildConfig(GrpcTestConfig, {
    AUTH__JWT_SECRET_KEY: SECRET,
    GRPC_RATE_LIMIT__IS_ENABLED: 'true',
    GRPC_RATE_LIMIT__KEY_PREFIX: PREFIX,
  });
  const limiter: Limiter = { config, windows, store: new InMemoryRateLimitStore(), trusted: [], extra: {} };
  world.store('grpc.limiter', limiter);
  return limiter;
}

function limiterOf(world: ScenarioContext): Limiter {
  return world.require<Limiter>('grpc.limiter');
}

async function serverOf(world: ScenarioContext, decorated: boolean): Promise<TestServer> {
  const running = world.get<TestServer>('grpc.server');
  if (running !== undefined) return running;
  const limiter = limiterOf(world);
  return startGrpcServer(world, {
    config: limiter.config,
    decorators: decorated ? limiter.windows.map((window) => GrpcRateLimit(window)) : [],
    interceptors: [new PassThrough()],
    behaviour: {
      unary: (request) => {
        world.store('grpc.handled', (world.get<number>('grpc.handled') ?? 0) + 1);
        return world.get('grpc.returnsNothing') === true ? undefined : { data: request.data };
      },
    },
    rateLimit: { store: limiter.store, trustedProxyHosts: limiter.trusted, ...limiter.extra },
  });
}

const OUTCOMES: Partial<Record<status, string>> = {
  [status.RESOURCE_EXHAUSTED]: 'rate_limited',
  [status.UNAVAILABLE]: 'unavailable',
};

async function invokeTimes(
  world: ScenarioContext,
  count: number,
  metadata: Record<string, string> = {},
  decorated = true,
): Promise<void> {
  const server = await serverOf(world, decorated);
  const outcomes: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const { error } = await invoke(server.url, 'unary_unary', { metadata });
    outcomes.push(error === undefined ? 'allowed' : (OUTCOMES[error.code] ?? status[error.code]));
  }
  world.store('grpc.outcomes', outcomes);
}

Given('a gRPC rate limit interceptor allowing {int} calls per {int} seconds', function (this: ScenarioContext, calls: number, seconds: number) {
  createLimiter(this, [{ callsCount: calls, seconds }]);
});

Given(
  'a gRPC JWT rate limit interceptor allowing {int} calls per {int} seconds',
  function (this: ScenarioContext, calls: number, seconds: number) {
    createLimiter(this, [{ callsCount: calls, seconds }]);
  },
);

Given(
  'a gRPC rate limit interceptor with burst {int} calls per {int} seconds and sustained {int} calls per {int} seconds',
  function (this: ScenarioContext, burst: number, burstSeconds: number, sustained: number, sustainedSeconds: number) {
    createLimiter(this, [
      { callsCount: burst, seconds: burstSeconds },
      { callsCount: sustained, seconds: sustainedSeconds },
    ]);
  },
);

Given('the interceptor counts in the memory counter store', function (this: ScenarioContext) {
  limiterOf(this).store = new InMemoryRateLimitStore();
});

Given('the interceptor counts in the redis counter store', async function (this: ScenarioContext) {
  const adapter = new RedisAdapter(containerConfig());
  this.onCleanup(() => adapter.close());
  await adapter.connect();
  await adapter.flushDb();
  limiterOf(this).store = redisRateLimitStore(adapter);
});

Given('the gRPC rate limiter fails open', function (this: ScenarioContext) {
  limiterOf(this).config.GRPC_RATE_LIMIT.FAIL_CLOSED = false;
});

Given('the gRPC rate limit identifier function fails', function (this: ScenarioContext) {
  limiterOf(this).extra.identifierFn = () => {
    throw new Error('identity lookup failed');
  };
});

Given('the gRPC rate limiter trusts proxy {string}', function (this: ScenarioContext, host: string) {
  limiterOf(this).trusted.push(host);
});

Given('the interceptor is built with a caller store whose backend is down', function (this: ScenarioContext) {
  const down = (): Promise<never> => Promise.reject(new BackendDown('backend down'));
  limiterOf(this).store = { increx: down, pttl: down };
  limiterOf(this).extra.storeErrors = [BackendDown];
});

Given('JWT access tokens for gRPC user A and user B', async function (this: ScenarioContext) {
  const jwt = new JwtUtils(limiterOf(this).config.AUTH);
  this.store('grpc.tokens', {
    A: await jwt.createAccessToken(crypto.randomUUID()),
    B: await jwt.createAccessToken(crypto.randomUUID()),
  });
});

When(/^(\d+) decorated gRPC RPCs? (?:are|is) invoked$/, async function (this: ScenarioContext, count: string) {
  await invokeTimes(this, Number(count));
});

When('{int} undecorated gRPC RPCs are invoked', async function (this: ScenarioContext, count: number) {
  await invokeTimes(this, count, {}, false);
});

When(
  '{int} decorated gRPC RPCs are invoked with JWT token for user {word}',
  async function (this: ScenarioContext, count: number, user: 'A' | 'B') {
    const tokens = this.require<Record<'A' | 'B', string>>('grpc.tokens');
    await invokeTimes(this, count, { authorization: `Bearer ${tokens[user]}` });
  },
);

When(
  /^(\d+) decorated gRPC RPCs are invoked with forwarded client (.+)$/,
  async function (this: ScenarioContext, count: string, forwarded: string) {
    await invokeTimes(this, Number(count), { 'x-forwarded-for': forwarded });
  },
);

async function breakRedis(world: ScenarioContext): Promise<void> {
  const config = new RedisConfigSection();
  config.PORT = 1;
  config.SOCKET_TIMEOUT = 0.3;
  const adapter = new RedisAdapter(config);
  world.onCleanup(async () => {
    await captureError(() => adapter.close());
  });
  limiterOf(world).store = redisRateLimitStore(adapter);
}

When('{int} decorated gRPC RPC is invoked while Redis is unavailable', async function (this: ScenarioContext, count: number) {
  await breakRedis(this);
  await invokeTimes(this, count);
});

When(
  '{int} decorated gRPC RPC whose handler returns nothing is invoked while Redis is unavailable',
  async function (this: ScenarioContext, count: number) {
    this.store('grpc.returnsNothing', true);
    await breakRedis(this);
    await invokeTimes(this, count);
  },
);

When(
  '{int} RPCs are invoked on a real server where another interceptor follows the rate limiter',
  async function (this: ScenarioContext, count: number) {
    await invokeTimes(this, count);
  },
);

Then('gRPC outcome {int} should be {word}', function (this: ScenarioContext, position: number, outcome: string) {
  assert.equal(this.require<string[]>('grpc.outcomes')[position - 1], outcome);
});

Then('the gRPC handler should have run {int} time', function (this: ScenarioContext, times: number) {
  assert.equal(this.get('grpc.handled'), times);
});

Then('the gRPC burst window counter should be {int}', async function (this: ScenarioContext, expected: number) {
  const { store, windows } = limiterOf(this);
  const burst = RateLimitUtils.computeRateLimitWindow(windows[0]);
  const key = `${PREFIX}:127.0.0.1:${UNARY_PATH}:${burst.callsCount}x${burst.windowMs}ms`;
  const [value] = await store.increx(key, { byInt: 0 });
  assert.equal(value, expected);
});

When('the gRPC peer is missing', function (this: ScenarioContext) {
  this.store('grpc.peer', parsePeer(undefined));
});

When('the gRPC peer {string} is parsed', function (this: ScenarioContext, peer: string) {
  this.store('grpc.peer', parsePeer(peer));
});

Then('the parsed gRPC peer should be {string}', function (this: ScenarioContext, host: string) {
  assert.equal(this.get('grpc.peer'), host);
});

When(
  'compute_rate_limit_window is called with calls_count {int} and seconds {int}',
  async function (this: ScenarioContext, callsCount: number, seconds: number) {
    this.store('error', await captureError(() => RateLimitUtils.computeRateLimitWindow({ callsCount, seconds })));
  },
);

When(
  'compute_rate_limit_window is called with calls_count {int} and seconds {int} and minutes {int}',
  async function (this: ScenarioContext, callsCount: number, seconds: number, minutes: number) {
    this.store('error', await captureError(() => RateLimitUtils.computeRateLimitWindow({ callsCount, seconds, minutes })));
  },
);

Then('an InvalidArgumentError should be raised', function (this: ScenarioContext) {
  assert.ok(this.get('error') instanceof InvalidArgumentError);
});

Given('an in-memory rate limit store', function (this: ScenarioContext) {
  this.store('grpc.store', new InMemoryRateLimitStore());
});

function storeOf(world: ScenarioContext): InMemoryRateLimitStore {
  return world.require<InMemoryRateLimitStore>('grpc.store');
}

When(
  'the counter {string} is incremented {int} times with a limit of {int} per {int} ms',
  async function (this: ScenarioContext, name: string, calls: number, limit: number, window: number) {
    for (let index = 0; index < calls; index += 1) {
      const options = { byInt: 1, uBound: limit, saturate: true, px: window, enx: true };
      const [, applied] = await storeOf(this).increx(name, options);
      this.store('grpc.applied', applied);
    }
  },
);

When('the counter {string} is refunded {int} times', async function (this: ScenarioContext, name: string, refunds: number) {
  for (let index = 0; index < refunds; index += 1) {
    await storeOf(this).increx(name, { byInt: -1, lBound: 0, saturate: true });
  }
});

When('{int} ms pass', async function (milliseconds: number) {
  await sleep(milliseconds);
});

Then('the last increment should apply {int}', function (this: ScenarioContext, applied: number) {
  assert.equal(this.get('grpc.applied'), applied);
});

Then('the counter {string} should have a time to live below {int} ms', async function (this: ScenarioContext, name: string, limit: number) {
  const remaining = await storeOf(this).pttl(name);
  assert.ok(remaining > 0 && remaining < limit, String(remaining));
});

Then('the counter {string} should hold {int}', async function (this: ScenarioContext, name: string, expected: number) {
  const [value] = await storeOf(this).increx(name, { byInt: 0 });
  assert.equal(value, expected);
});

Then('the counter {string} should have no time to live record', async function (this: ScenarioContext, name: string) {
  assert.equal(await storeOf(this).pttl(name), -2);
});
