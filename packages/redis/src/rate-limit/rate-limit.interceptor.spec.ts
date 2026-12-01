import 'reflect-metadata';
import { Controller, Get, Module } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR, HttpAdapterHost } from '@nestjs/core';
import { DomainExceptionFilter } from '@archinest/core';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RedisMock } from '../mocks/redis.mock.js';
import { RedisModule } from '../redis.module.js';
import { RateLimit, SkipRateLimit } from './rate-limit.decorator.js';
import { RateLimitInterceptor } from './rate-limit.interceptor.js';
import { perMinute, perSecond } from './rate-limit-window.js';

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

function filterProvider(): { provide: typeof APP_FILTER; useFactory: (host: HttpAdapterHost) => DomainExceptionFilter; inject: [typeof HttpAdapterHost] } {
  return { provide: APP_FILTER, useFactory: (host: HttpAdapterHost) => new DomainExceptionFilter(host), inject: [HttpAdapterHost] };
}

describe('RateLimitInterceptor over HTTP', () => {
  let app: INestApplication;
  let base: string;
  let redis: RedisMock;

  async function boot(rateLimit: Record<string, unknown> = {}): Promise<void> {
    @Module({
      imports: [
        RedisModule.forTesting({
          rateLimit: { defaultWindows: [], trustedProxies: ['127.0.0.1', '::1', '::ffff:127.0.0.1'], ...rateLimit },
        }),
      ],
      controllers: [ThingsController, PlainController],
      providers: [filterProvider()],
    })
    class TestModule {}
    const moduleRef = await Test.createTestingModule({ imports: [TestModule] }).compile();
    app = moduleRef.createNestApplication();
    const interceptor = app.get(RateLimitInterceptor);
    app.useGlobalInterceptors(interceptor);
    await app.listen(0, '127.0.0.1');
    base = (await app.getUrl()).replace('[::1]', '127.0.0.1');
    redis = app.get(RedisMock);
  }

  beforeEach(async () => {
    await boot();
  });

  afterEach(async () => {
    await app.close();
  });

  it('lets calls through under the limit and exposes rate limit headers', async () => {
    const response = await fetch(`${base}/things/open`);

    expect(response.status).toBe(200);
    expect(response.headers.get('x-ratelimit-limit')).toBe('3');
    expect(response.headers.get('x-ratelimit-remaining')).toBe('2');
    expect(Number(response.headers.get('x-ratelimit-reset'))).toBeGreaterThan(0);
    expect(response.headers.get('retry-after')).toBeNull();
  });

  it('answers 429 with the stable error body once the class level limit is spent', async () => {
    for (let call = 0; call < 3; call += 1) await fetch(`${base}/things/open`);

    const response = await fetch(`${base}/things/open`);
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('60');
    expect(response.headers.get('x-ratelimit-remaining')).toBe('0');
    expect(body).toMatchObject({ statusCode: 429, code: 'RATE_LIMIT_EXCEEDED', details: { limit: 3, retryAfterSeconds: 60 } });
  });

  it('lets a handler override the class level limit', async () => {
    expect((await fetch(`${base}/things/strict`)).status).toBe(200);
    expect((await fetch(`${base}/things/strict`)).status).toBe(429);
    expect((await fetch(`${base}/things/open`)).status).toBe(200);
  });

  it('skips handlers marked with SkipRateLimit', async () => {
    for (let call = 0; call < 10; call += 1) expect((await fetch(`${base}/things/free`)).status).toBe(200);
  });

  it('does nothing for routes without a limit', async () => {
    const response = await fetch(`${base}/plain`);

    expect(response.status).toBe(200);
    expect(response.headers.get('x-ratelimit-limit')).toBeNull();
  });

  it('identifies callers with a custom function', async () => {
    const call = (key: string): Promise<Response> => fetch(`${base}/things/keyed`, { headers: { 'x-api-key': key } });

    expect((await call('a')).status).toBe(200);
    expect((await call('b')).status).toBe(200);
    expect((await call('a')).status).toBe(429);
  });

  it('charges the declared cost', async () => {
    expect((await fetch(`${base}/things/costly`)).headers.get('x-ratelimit-remaining')).toBe('2');
    expect((await fetch(`${base}/things/costly`)).status).toBe(429);
  });

  it('applies every stacked window', async () => {
    expect((await fetch(`${base}/things/stacked`)).status).toBe(200);
    expect((await fetch(`${base}/things/stacked`)).status).toBe(200);
    expect((await fetch(`${base}/things/stacked`)).status).toBe(429);
  });

  it('trusts x-forwarded-for only from trusted proxies', async () => {
    const call = (address: string): Promise<Response> => fetch(`${base}/things/strict`, { headers: { 'x-forwarded-for': address } });

    expect((await call('9.9.9.9')).status).toBe(200);
    expect((await call('8.8.8.8')).status).toBe(200);
    expect((await call('9.9.9.9')).status).toBe(429);
    const keys = await redis.keys.keys('ratelimit:*');
    expect(keys.some((key) => key.endsWith('ip:9.9.9.9'))).toBe(true);
    expect(keys.some((key) => key.endsWith('ip:8.8.8.8'))).toBe(true);
  });

  it('allows again after the window passes', async () => {
    await fetch(`${base}/things/strict`);
    expect((await fetch(`${base}/things/strict`)).status).toBe(429);

    redis.advanceTime(61_000);

    expect((await fetch(`${base}/things/strict`)).status).toBe(200);
  });
});

describe('RateLimitInterceptor options', () => {
  let app: INestApplication;
  let base: string;

  afterEach(async () => {
    await app.close();
  });

  async function boot(rateLimit: Record<string, unknown>, controllers: (new () => object)[]): Promise<void> {
    @Module({ imports: [RedisModule.forTesting({ rateLimit })], controllers, providers: [filterProvider()] })
    class TestModule {}
    const moduleRef = await Test.createTestingModule({ imports: [TestModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalInterceptors(app.get(RateLimitInterceptor));
    await app.listen(0, '127.0.0.1');
    base = (await app.getUrl()).replace('[::1]', '127.0.0.1');
  }

  it('applies default windows to routes without a decorator and honours skipPaths', async () => {
    await boot({ defaultWindows: [perMinute(1)], skipPaths: ['/plain/health'] }, [PlainController]);

    expect((await fetch(`${base}/plain`)).status).toBe(200);
    expect((await fetch(`${base}/plain`)).status).toBe(429);
    for (let call = 0; call < 5; call += 1) expect((await fetch(`${base}/plain/health`)).status).toBe(200);
  });

  it('can omit the headers', async () => {
    await boot({ defaultWindows: [perMinute(5)], headers: false }, [PlainController]);

    const response = await fetch(`${base}/plain`);

    expect(response.status).toBe(200);
    expect(response.headers.get('x-ratelimit-limit')).toBeNull();
  });

  it('ignores untrusted forwarding headers', async () => {
    await boot({ defaultWindows: [perMinute(1)] }, [PlainController]);

    expect((await fetch(`${base}/plain`, { headers: { 'x-forwarded-for': '1.1.1.1' } })).status).toBe(200);
    expect((await fetch(`${base}/plain`, { headers: { 'x-forwarded-for': '2.2.2.2' } })).status).toBe(429);
  });
});

describe('RateLimitInterceptor wiring', () => {
  it('can be bound as APP_INTERCEPTOR with useExisting', async () => {
    @Module({
      imports: [RedisModule.forTesting()],
      controllers: [ThingsController],
      providers: [filterProvider(), { provide: APP_INTERCEPTOR, useExisting: RateLimitInterceptor }],
    })
    class TestModule {}
    const moduleRef = await Test.createTestingModule({ imports: [TestModule] }).compile();
    const app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
    const base = (await app.getUrl()).replace('[::1]', '127.0.0.1');

    const first = await fetch(`${base}/things/strict`);
    const second = await fetch(`${base}/things/strict`);

    expect([first.status, second.status]).toEqual([200, 429]);
    await app.close();
  });
});
