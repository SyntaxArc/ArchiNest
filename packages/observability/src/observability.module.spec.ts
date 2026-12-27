import 'reflect-metadata';
import { Writable } from 'node:stream';
import { Controller, Get, Injectable, Logger, Module, Param } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { SpanStatusCode } from '@opentelemetry/api';
import {
  APPLICATION_LOGGER,
  DomainExceptionFilter,
  InternalError,
  NotFoundError,
  LogLevel,
  LoggingConfigSection,
  OtelConfigSection,
  OtlpProtocol,
} from '@archinest/core';
import { ClsModule } from 'nestjs-cls';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RequestContext } from './context/request-context.js';
import { HealthModule } from './health/health.module.js';
import { healthIndicator } from './health/health-indicator.js';
import { StructuredLogger } from './logging/structured-logger.js';
import { CountCalls } from './metrics/metric-decorators.js';
import { Metrics } from './metrics/metrics.js';
import { ObservabilityModule } from './observability.module.js';
import { ObservabilityHealthIndicator } from './nest/observability.health.js';
import { ObservabilityService } from './nest/observability.service.js';
import { InMemoryTelemetry } from './testing/index.js';
import { TraceSpan } from './tracing/trace.decorators.js';
import { isObservabilityStarted, shutdownObservability } from './sdk/start.js';

@Injectable()
class OrderLogic {
  constructor(
    private readonly context: RequestContext,
    private readonly metrics: Metrics,
  ) {}

  @TraceSpan({ captureArgs: ['id'] })
  @CountCalls()
  async find(id: string): Promise<{ id: string; requestId: string | undefined }> {
    await Promise.resolve();
    if (id === '404') throw new NotFoundError({ id });
    if (id === '500') throw new InternalError({ id });
    this.metrics.counter('orders.found').add(1);
    return { id, requestId: this.context.requestId };
  }
}

@Controller('orders')
class OrderController {
  private readonly logger = new Logger(OrderController.name);

  constructor(
    private readonly logic: OrderLogic,
    private readonly context: RequestContext,
  ) {}

  @Get(':id')
  async show(@Param('id') id: string): Promise<{ id: string; requestId: string | undefined }> {
    this.context.setActor({ id: 'user-9', type: 'user' });
    this.logger.log({ message: 'showing order', id, password: 'hunter2' });
    return this.logic.find(id);
  }
}

@Controller('health-like')
class IgnoredController {
  @Get()
  ok(): string {
    return 'ok';
  }
}

@Module({
  controllers: [OrderController, IgnoredController],
  providers: [OrderLogic, { provide: APP_FILTER, useClass: DomainExceptionFilter }],
})
class OrdersModule {}

interface Harness {
  app: INestApplication;
  base: string;
  telemetry: InMemoryTelemetry;
  lines: () => Array<Record<string, unknown>>;
}

async function boot(extra: { health?: boolean } = {}): Promise<Harness> {
  const telemetry = new InMemoryTelemetry({ INSTRUMENTATIONS: [], EXCLUDED_URLS: ['^/health'] });
  telemetry.start();
  const written: string[] = [];
  const destination = new Writable({
    write(chunk, _encoding, callback) {
      written.push(String(chunk));
      callback();
    },
  });
  const logging = new LoggingConfigSection();
  logging.LEVEL = LogLevel.Debug;
  logging.JSON = true;
  const moduleRef = await Test.createTestingModule({
    imports: [
      ObservabilityModule.forRoot({ config: telemetry.config, logging, logDestination: destination }),
      ...(extra.health === true
        ? [
            HealthModule.register({
              readiness: [healthIndicator('db', () => true), healthIndicator('cache', () => false)],
              liveness: [healthIndicator('process', () => ({ status: 'up' as const, details: { pid: 1 } }))],
            }),
          ]
        : []),
      OrdersModule,
    ],
  }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  app.useLogger(app.get(StructuredLogger));
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address() as { port: number };
  return {
    app,
    base: `http://127.0.0.1:${address.port}`,
    telemetry,
    lines: () => written.flatMap((chunk) => chunk.split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as Record<string, unknown>)),
  };
}

let harness: Harness | undefined;

beforeEach(() => {
  harness = undefined;
});

afterEach(async () => {
  vi.restoreAllMocks();
  await harness?.app.close();
  await shutdownObservability();
});

describe('ObservabilityModule request flow', () => {
  it('assigns a request id, echoes it, and exposes it to logic, logs and spans', async () => {
    harness = await boot();

    const response = await fetch(`${harness.base}/orders/7`);
    const body = (await response.json()) as { id: string; requestId: string };

    expect(response.status).toBe(200);
    const header = response.headers.get('x-request-id');
    expect(header).toMatch(/^[0-9a-f-]{36}$/);
    expect(body.requestId).toBe(header);
    const log = harness.lines().find((line) => line['message'] === 'showing order');
    expect(log).toMatchObject({
      request_id: header,
      actor_id: 'user-9',
      actor_type: 'user',
      context: 'OrderController',
      password: '***',
      service: 'test-service',
    });
    const handlerSpan = harness.telemetry.spanNamed('OrderController.show');
    expect(handlerSpan?.attributes['nest.controller']).toBe('OrderController');
    expect(log?.['trace_id']).toBe(handlerSpan?.spanContext().traceId);
    const logicSpan = harness.telemetry.spanNamed('OrderLogic.find');
    expect(logicSpan?.attributes['code.function.arg.id']).toBe('7');
    expect(logicSpan?.parentSpanContext?.spanId).toBe(handlerSpan?.spanContext().spanId);
  });

  it('keeps a well-formed incoming request id and replaces a hostile one', async () => {
    harness = await boot();

    const kept = await fetch(`${harness.base}/orders/1`, { headers: { 'x-request-id': 'abc-123' } });
    const replaced = await fetch(`${harness.base}/orders/1`, { headers: { 'x-request-id': 'bad id with spaces\t' } });

    expect(kept.headers.get('x-request-id')).toBe('abc-123');
    expect(replaced.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('records domain failures on the span and in HTTP metrics with route templates', async () => {
    harness = await boot();

    expect((await fetch(`${harness.base}/orders/404`)).status).toBe(404);
    expect((await fetch(`${harness.base}/orders/500`)).status).toBe(500);
    await fetch(`${harness.base}/orders/1`);

    const notFound = harness.telemetry.spans.find(
      (span) => span.name === 'OrderController.show' && span.attributes['error.type'] === 'NOT_FOUND',
    );
    expect(notFound?.status.code).toBe(SpanStatusCode.UNSET);
    const failed = harness.telemetry.spans.find(
      (span) => span.name === 'OrderController.show' && span.attributes['error.type'] === 'INTERNAL_ERROR',
    );
    expect(failed?.status.code).toBe(SpanStatusCode.ERROR);

    const duration = await harness.telemetry.metric('app.http.server.request.duration');
    const byStatus = Object.fromEntries(
      duration!.dataPoints.map((point) => [point.attributes['http.response.status_code'], point.attributes]),
    );
    expect(byStatus[200]).toMatchObject({ 'http.request.method': 'GET', 'http.route': '/orders/:id' });
    expect(byStatus[404]).not.toHaveProperty(['error.type']);
    expect(byStatus[500]).toMatchObject({ 'error.type': 'INTERNAL_ERROR' });
    const active = await harness.telemetry.metric('app.http.server.active_requests');
    expect(active?.dataPoints[0]?.value).toBe(0);
    expect((await harness.telemetry.metric('orders.found'))?.dataPoints[0]?.value).toBe(1);
  });

  it('skips tracing and request metrics for excluded URLs', async () => {
    harness = await boot();

    const response = await fetch(`${harness.base}/health-like`);
    await fetch(`${harness.base}/orders/1`);

    expect(response.status).toBe(200);
    expect(harness.telemetry.spans.some((span) => span.name === 'IgnoredController.ok')).toBe(false);
    const duration = await harness.telemetry.metric('app.http.server.request.duration');
    expect(duration?.dataPoints.map((point) => point.attributes['http.route'])).toEqual(['/orders/:id']);
  });

  it('reports its own state through a health indicator usable by HealthModule', async () => {
    harness = await boot();
    const indicator = harness.app.get(ObservabilityHealthIndicator);

    expect(indicator.check()).toMatchObject({ status: 'up', details: { enabled: true, started: true } });
    await shutdownObservability();
    expect(indicator.check().status).toBe('down');
  });

  it('registers its logger as the logger of the application', async () => {
    harness = await boot();

    expect(harness.app.get(APPLICATION_LOGGER)).toBe(harness.app.get(StructuredLogger));
  });

  it('flushes and reports status through the service', async () => {
    harness = await boot();

    const status = harness.app.get(ObservabilityService).status();

    expect(status).toMatchObject({ enabled: true, started: true, service: { name: 'test-service' } });
    await expect(harness.app.get(ObservabilityService).flush()).resolves.toBeUndefined();
  });
});

describe('ObservabilityModule wiring', () => {
  it('works with forRootAsync and an application-owned ClsModule', async () => {
    const telemetry = new InMemoryTelemetry({ INSTRUMENTATIONS: [] });
    telemetry.start();
    const moduleRef = await Test.createTestingModule({
      imports: [
        ClsModule.forRoot({ global: true }),
        ObservabilityModule.forRootAsync({
          registerCls: false,
          tracingInterceptor: false,
          httpMetricsInterceptor: false,
          useFactory: () => ({ config: telemetry.config }),
        }),
        OrdersModule,
      ],
    }).compile();
    const app = moduleRef.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    const port = (app.getHttpServer().address() as { port: number }).port;

    const response = await fetch(`http://127.0.0.1:${port}/orders/2`);

    expect(response.headers.get('x-request-id')).toBeTruthy();
    expect(telemetry.spanNamed('OrderController.show')).toBeUndefined();
    expect(telemetry.spanNamed('OrderLogic.find')).toBeDefined();
    expect(await telemetry.metric('app.http.server.request.duration')).toBeUndefined();
    await app.close();
  });

  it('starts the SDK late with a warning when it was not started before', async () => {
    const config = Object.assign(new OtelConfigSection(), {
      IS_ENABLED: true,
      INSTRUMENTATIONS: [],
      RESOURCE_DETECTORS: [],
      TRACES_ENABLED: false,
      METRICS_ENABLED: false,
      LOGS_ENABLED: false,
    });
    const moduleRef = await Test.createTestingModule({
      imports: [ObservabilityModule.forRoot({ config })],
    }).compile();
    const app = moduleRef.createNestApplication({ logger: false });

    await app.init();

    expect(app.get(ObservabilityService).status().started).toBe(true);
    await app.close();
    expect(app.get(ObservabilityService).status().started).toBe(false);
  });

  it('leaves the SDK alone when startSdk is false', async () => {
    const config = Object.assign(new OtelConfigSection(), { IS_ENABLED: true });
    const moduleRef = await Test.createTestingModule({
      imports: [ObservabilityModule.forRoot({ config, startSdk: false })],
    }).compile();
    const app = moduleRef.createNestApplication({ logger: false });

    await app.init();

    expect(app.get(ObservabilityService).status().started).toBe(false);
    await app.close();
  });
});

describe('ObservabilityModule starting the SDK by itself', () => {
  async function compile(patch: Partial<OtelConfigSection> = {}, options: { startSdk?: boolean } = {}): Promise<string[]> {
    const warnings: string[] = [];
    vi.spyOn(Logger.prototype, 'warn').mockImplementation((message: unknown) => void warnings.push(String(message)));
    const config = Object.assign(new OtelConfigSection(), {
      IS_ENABLED: true,
      PROTOCOL: OtlpProtocol.HttpJson,
      OTLP_ENDPOINT: 'http://127.0.0.1:9',
      INSTRUMENTATIONS: [],
      RESOURCE_DETECTORS: [],
      SYSTEM_METRICS_ENABLED: false,
      METRIC_EXPORT_INTERVAL_MS: 3600000,
      ...patch,
    });
    await Test.createTestingModule({ imports: [ObservabilityModule.forRoot({ config, ...options })] }).compile();
    return warnings;
  }

  const lateStart = expect.stringContaining('OpenTelemetry SDK was not started before the application') as unknown as string;

  it('starts it with a warning when it is not running', async () => {
    expect(isObservabilityStarted()).toBe(false);

    const warnings = await compile();

    expect(isObservabilityStarted()).toBe(true);
    expect(warnings).toContainEqual(lateStart);
  });

  it('does not start it when startSdk is false', async () => {
    const warnings = await compile({}, { startSdk: false });

    expect(isObservabilityStarted()).toBe(false);
    expect(warnings).not.toContainEqual(lateStart);
  });

  it('does not start it when observability is off', async () => {
    const warnings = await compile({ IS_ENABLED: false });

    expect(isObservabilityStarted()).toBe(false);
    expect(warnings).not.toContainEqual(lateStart);
  });
});

describe('HealthModule through Nest', () => {
  it('serves liveness and fails readiness with 503 and the full report', async () => {
    harness = await boot({ health: true });

    const live = await fetch(`${harness.base}/health/live`);
    const ready = await fetch(`${harness.base}/health/ready`);

    expect(live.status).toBe(200);
    expect(await live.json()).toMatchObject({ status: 'up', checks: { process: { status: 'up', details: { pid: 1 } } } });
    expect(ready.status).toBe(503);
    expect(await ready.json()).toMatchObject({
      status: 'down',
      checks: { db: { status: 'up' }, cache: { status: 'down' } },
    });
    expect(harness.telemetry.spans.some((span) => span.name.startsWith('HealthController'))).toBe(false);
    expect(await harness.telemetry.metric('app.http.server.request.duration')).toBeUndefined();
  });
});
