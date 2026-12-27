import 'reflect-metadata';
import { EventEmitter } from 'node:events';
import { BadRequestException, HttpException } from '@nestjs/common';
import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { InternalError, NotFoundError } from '@archinest/core';
import { Observable, Subject, lastValueFrom, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { InMemoryTelemetry } from '../testing/index.js';
import { HttpMetricsInterceptor } from './http-metrics.interceptor.js';
import { Metrics } from './metrics.js';

const DURATION = 'app.http.server.request.duration';
const ACTIVE = 'app.http.server.active_requests';

let telemetry: InMemoryTelemetry;
let interceptor: HttpMetricsInterceptor;

beforeEach(() => {
  telemetry = new InMemoryTelemetry({ EXCLUDED_URLS: ['^/health'] });
  telemetry.start();
  const options = { config: telemetry.config };
  interceptor = new HttpMetricsInterceptor(new Metrics(options), options);
});

afterEach(async () => {
  await telemetry.stop();
});

function httpContext(request: object, response: object, type = 'http'): ExecutionContext {
  return {
    getType: () => type,
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }),
  } as unknown as ExecutionContext;
}

function handler(source: Observable<unknown>): CallHandler {
  return { handle: () => source };
}

function liveResponse(statusCode = 200): EventEmitter & { statusCode: number } {
  return Object.assign(new EventEmitter(), { statusCode });
}

function run(response: object, source: Observable<unknown>, request: object = { method: 'GET', url: '/x' }): Promise<unknown> {
  return lastValueFrom(interceptor.intercept(httpContext(request, response), handler(source)));
}

function failing(error: unknown): Observable<never> {
  return throwError(() => error);
}

async function points(): Promise<Record<string, unknown>[]> {
  return (await telemetry.metric(DURATION))?.dataPoints.map((point) => point.attributes) ?? [];
}

async function active(): Promise<unknown> {
  return (await telemetry.metric(ACTIVE))?.dataPoints[0]?.value;
}

function expected(status: number, errorType?: string): Record<string, unknown> {
  return {
    'http.request.method': 'GET',
    'http.response.status_code': status,
    ...(errorType === undefined ? {} : { 'error.type': errorType }),
  };
}

describe('HttpMetricsInterceptor', () => {
  it('records a success with the Express route', async () => {
    await run({ statusCode: 201 }, of('a'), { method: 'GET', url: '/users/5', baseUrl: '/users', route: { path: '/:id' } });

    await expect(points()).resolves.toEqual([{ ...expected(201), 'http.route': '/users/:id' }]);
  });

  it('records a success with the Fastify route', async () => {
    await run({ statusCode: 200 }, of('a'), { method: 'GET', url: '/things/1', routeOptions: { url: '/things/:id' } });

    await expect(points()).resolves.toEqual([{ ...expected(200), 'http.route': '/things/:id' }]);
  });

  it('uses the status as the error type of a completed 5xx response', async () => {
    await run({ statusCode: 503 }, of('a'));

    await expect(points()).resolves.toEqual([expected(503, '503')]);
  });

  it.each([
    ['a domain 404 that ends with 500', () => new NotFoundError(), 500, 'NOT_FOUND'],
    ['a domain 404 that ends with 404', () => new NotFoundError(), 404, undefined],
    ['a Nest 400 that ends with 400', () => new BadRequestException(), 400, undefined],
    ['a failure after the stream had started', () => new TypeError('cut'), 200, 'TypeError'],
  ])('waits for the response to close for %s', async (_name, create, status, errorType) => {
    const response = liveResponse();

    await expect(run(response, failing(create()))).rejects.toThrow();

    await expect(points()).resolves.toEqual([]);
    await expect(active()).resolves.toBe(1);
    response.statusCode = status;
    response.emit('close');
    await expect(points()).resolves.toEqual([expected(status, errorType)]);
    await expect(active()).resolves.toBe(0);
  });

  it('listens on the raw response of Fastify', async () => {
    const raw = liveResponse();

    await expect(run({ raw, statusCode: 200 }, failing(new InternalError()))).rejects.toThrow(InternalError);

    await expect(points()).resolves.toEqual([]);
    expect(raw.listenerCount('close')).toBe(1);
    raw.statusCode = 500;
    raw.emit('close');
    await expect(points()).resolves.toEqual([expected(500, 'INTERNAL_ERROR')]);
  });

  it.each([
    ['a core error', () => new NotFoundError(), 404, undefined],
    ['a Nest HttpException', () => new HttpException('x', 502), 502, 'HttpException'],
    ['any other error', () => new TypeError('x'), 500, 'TypeError'],
  ])('records at once with the status of %s when the response cannot report its end', async (_name, create, status, errorType) => {
    await expect(run({ statusCode: 200 }, failing(create()))).rejects.toThrow();

    await expect(points()).resolves.toEqual([expected(status, errorType)]);
  });

  it.each([
    ['ended', { writableEnded: true }],
    ['was destroyed', { destroyed: true }],
  ])('records at once with the response status when it already %s', async (_name, state) => {
    const response = Object.assign(liveResponse(502), state);

    await expect(run(response, failing(new NotFoundError()))).rejects.toThrow(NotFoundError);

    await expect(points()).resolves.toEqual([expected(502, 'NOT_FOUND')]);
    expect(response.listenerCount('close')).toBe(0);
  });

  it('counts a request as active only while it is in flight', async () => {
    const source = new Subject<number>();

    const done = run({ statusCode: 200 }, source);

    await expect(active()).resolves.toBe(1);
    source.next(1);
    source.complete();
    await done;
    await expect(active()).resolves.toBe(0);
  });

  it('stops counting a request after a failure', async () => {
    await expect(run({}, failing(new Error('x')))).rejects.toThrow('x');

    await expect(active()).resolves.toBe(0);
  });

  it('stops counting and records once when the subscriber leaves early', async () => {
    const subscription = interceptor
      .intercept(httpContext({ method: 'GET', url: '/x' }, {}), handler(new Observable(() => undefined)))
      .subscribe();
    await expect(active()).resolves.toBe(1);

    subscription.unsubscribe();

    await expect(active()).resolves.toBe(0);
    await expect(points()).resolves.toEqual([expected(499)]);
  });

  it.each([
    ['an excluded URL', { method: 'GET', originalUrl: '/health/ready?x=1' }, 'http'],
    ['a non-HTTP context', { method: 'GET', url: '/x' }, 'rpc'],
  ])('passes %s through without recording', async (_name, request, type) => {
    const source = of('value');

    const stream = interceptor.intercept(httpContext(request, {}, type), handler(source));

    expect(stream).toBe(source);
    await expect(lastValueFrom(stream)).resolves.toBe('value');
    await expect(telemetry.metric(DURATION)).resolves.toBeUndefined();
    await expect(telemetry.metric(ACTIVE)).resolves.toBeUndefined();
  });
});
