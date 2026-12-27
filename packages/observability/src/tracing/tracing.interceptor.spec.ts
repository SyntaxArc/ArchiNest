import 'reflect-metadata';
import { HttpException } from '@nestjs/common';
import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { SpanKind, SpanStatusCode, context, trace } from '@opentelemetry/api';
import { RPCType, setRPCMetadata } from '@opentelemetry/core';
import type { RPCMetadata } from '@opentelemetry/core';
import { Test } from '@nestjs/testing';
import { CLS_ID, ClsModule, ClsService } from 'nestjs-cls';
import { NotFoundError, OtelConfigSection } from '@archinest/core';
import { Observable, defer, firstValueFrom, lastValueFrom, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ACTOR_KEY, RequestContext } from '../context/request-context.js';
import { OBSERVABILITY_OPTIONS } from '../nest/observability.tokens.js';
import { InMemoryTelemetry } from '../testing/index.js';
import { TracingInterceptor, routeTemplate } from './tracing.interceptor.js';

class UsersController {}

function list(): void {}

function httpContext(request: Record<string, unknown>, type = 'http'): ExecutionContext {
  return {
    getType: () => type,
    getClass: () => UsersController,
    getHandler: () => list,
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({}) }),
  } as unknown as ExecutionContext;
}

function handler(source: Observable<unknown>): CallHandler {
  return { handle: () => source };
}

let telemetry: InMemoryTelemetry;
let interceptor: TracingInterceptor;
let cls: ClsService;

beforeEach(async () => {
  telemetry = new InMemoryTelemetry();
  telemetry.start();
  const moduleRef = await Test.createTestingModule({
    imports: [ClsModule.forRoot({ global: true })],
    providers: [
      RequestContext,
      TracingInterceptor,
      { provide: OBSERVABILITY_OPTIONS, useValue: { config: Object.assign(new OtelConfigSection(), { EXCLUDED_URLS: ['^/health'] }) } },
    ],
  }).compile();
  await moduleRef.init();
  interceptor = moduleRef.get(TracingInterceptor);
  cls = moduleRef.get(ClsService);
});

afterEach(async () => {
  await telemetry.stop();
});

describe('TracingInterceptor', () => {
  it('wraps the handler in an internal span and completes the stream', async () => {
    const result = await lastValueFrom(interceptor.intercept(httpContext({ url: '/users' }), handler(of('a', 'b'))));

    expect(result).toBe('b');
    const span = telemetry.spanNamed('UsersController.list');
    expect(span?.kind).toBe(SpanKind.INTERNAL);
    expect(span?.attributes).toMatchObject({
      'nest.controller': 'UsersController',
      'nest.handler': 'list',
      'nest.context_type': 'http',
    });
    expect(span?.ended).toBe(true);
  });

  it('runs the handler inside the span context', async () => {
    let seen: string | undefined;
    const source = defer(() => {
      seen = trace.getActiveSpan()?.spanContext().spanId;
      return of(1);
    });

    await firstValueFrom(interceptor.intercept(httpContext({ url: '/users' }), handler(source)));

    expect(seen).toBe(telemetry.spanNamed('UsersController.list')?.spanContext().spanId);
  });

  it('records errors and keeps the stream failing', async () => {
    await expect(
      lastValueFrom(interceptor.intercept(httpContext({ url: '/users' }), handler(throwError(() => new Error('db down'))))),
    ).rejects.toThrow('db down');

    const span = telemetry.spanNamed('UsersController.list');
    expect(span?.status).toEqual({ code: SpanStatusCode.ERROR, message: 'db down' });
    expect(span?.events[0]?.name).toBe('exception');
  });

  it('does not mark client-side domain and HTTP errors as failures', async () => {
    await expect(
      lastValueFrom(interceptor.intercept(httpContext({ url: '/users' }), handler(throwError(() => new NotFoundError())))),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      lastValueFrom(interceptor.intercept(httpContext({ url: '/users' }), handler(throwError(() => new HttpException('x', 400))))),
    ).rejects.toBeInstanceOf(HttpException);

    expect(telemetry.spans.map((span) => span.status.code)).toEqual([SpanStatusCode.UNSET, SpanStatusCode.UNSET]);
    expect(telemetry.spans.map((span) => span.attributes['error.type'])).toEqual(['NOT_FOUND', 'HttpException']);
  });

  it('ends the span when the subscriber unsubscribes early', async () => {
    const subscription = interceptor
      .intercept(httpContext({ url: '/users' }), handler(new Observable(() => undefined)))
      .subscribe();

    subscription.unsubscribe();

    expect(telemetry.spanNamed('UsersController.list')?.ended).toBe(true);
  });

  it('passes through excluded URLs without a span', async () => {
    await lastValueFrom(interceptor.intercept(httpContext({ originalUrl: '/health/ready?x=1' }), handler(of(1))));

    expect(telemetry.spans).toEqual([]);
  });

  it('traces non-http contexts too', async () => {
    await lastValueFrom(interceptor.intercept(httpContext({}, 'rpc'), handler(of(1))));

    expect(telemetry.spanNamed('UsersController.list')?.attributes['nest.context_type']).toBe('rpc');
  });

  it('enriches the enclosing server span with request id, actor and route', async () => {
    await new Promise<void>((resolve, reject) => {
      cls.run(() => {
        cls.setIfUndefined(CLS_ID, 'req-1');
        cls.set(ACTOR_KEY, { id: 'u-5', type: 'service' });
        trace.getTracer('http').startActiveSpan('GET /users/:id', (active) => {
          interceptor
            .intercept(httpContext({ url: '/users/5', route: { path: '/:id' }, baseUrl: '/users' }), handler(of(1)))
            .subscribe({ complete: () => { active.end(); resolve(); }, error: reject });
        });
      });
    });

    const enriched = telemetry.spanNamed('GET /users/:id');
    expect(enriched?.attributes).toMatchObject({ 'request.id': 'req-1', 'enduser.id': 'u-5', 'enduser.type': 'service', 'http.route': '/users/:id' });
  });
});

describe('TracingInterceptor route on the server span', () => {
  const shapes: [string, Record<string, unknown>][] = [
    ['Express', { url: '/users/5', baseUrl: '/users', route: { path: '/:id' } }],
    ['Fastify', { url: '/users/5', routeOptions: { url: '/users/:id' } }],
  ];

  it.each(shapes)('names the %s route on the HTTP RPC metadata and its span', async (_name, request) => {
    const server = trace.getTracer('http').startSpan('server');
    const active = trace.getTracer('http').startSpan('active');
    const metadata: RPCMetadata = { type: RPCType.HTTP, span: server };
    const scope = setRPCMetadata(trace.setSpan(context.active(), active), metadata);

    const stream = context.with(scope, () => interceptor.intercept(httpContext(request), handler(of(1))));
    await lastValueFrom(stream);
    server.end();
    active.end();

    expect(metadata.route).toBe('/users/:id');
    expect(telemetry.spanNamed('server')?.attributes['http.route']).toBe('/users/:id');
    expect(telemetry.spanNamed('active')?.attributes['http.route']).toBeUndefined();
  });

  it('falls back to the active span without RPC metadata', async () => {
    const active = trace.getTracer('http').startSpan('active');

    const stream = context.with(trace.setSpan(context.active(), active), () =>
      interceptor.intercept(httpContext({ url: '/things/1', routeOptions: { url: '/things/:id' } }), handler(of(1))),
    );
    await lastValueFrom(stream);
    active.end();

    expect(telemetry.spanNamed('active')?.attributes['http.route']).toBe('/things/:id');
  });
});

describe('routeTemplate', () => {
  it('reads Express and Fastify route patterns', () => {
    expect(routeTemplate({ route: { path: '/:id' }, baseUrl: '/orders' })).toBe('/orders/:id');
    expect(routeTemplate({ route: { path: '/x' } })).toBe('/x');
    expect(routeTemplate({ routeOptions: { url: '/things/:id' } })).toBe('/things/:id');
    expect(routeTemplate({})).toBeUndefined();
  });
});
