import 'reflect-metadata';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { DomainExceptionFilter, InternalError, LogLevel, LoggingConfigSection, NotFoundError, OtlpProtocol } from '@archinest/core';
import type { OtelConfigSection } from '@archinest/core';
import { CountCalls, MeasureDuration, Metrics, ObservabilityModule, RequestContext, StructuredLogger, Traced, TracedClass, TracedRoot, shutdownObservability } from '@archinest/observability';
import type { MeasureDurationOptions, MethodMetricOptions, ObservabilityModuleForRootOptions, TracedOptions } from '@archinest/observability';
import { context, trace } from '@opentelemetry/api';
import type { Context, Span } from '@opentelemetry/api';
import { InMemoryTelemetry } from '@archinest/observability/testing';
import { Controller, Get, Inject, Module, Param } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ClsModule } from 'nestjs-cls';
import { APP_FILTER } from '@nestjs/core';
import { collectorEndpoint, metricsOf, session, startCollectorTelemetry, waitForSignal } from './shared_telemetry_stack.js';
import type { CollectorSession } from './shared_telemetry_stack.js';
import type { ScenarioContext } from './scenario_context.js';
import { uniqueName } from './test_helpers.js';


export type Behaviour = 'returns' | 'throws-runtime' | 'throws-not-found';
export type Flavour = 'sync' | 'async';
export type DecoratorKind = 'traced' | 'traced-root' | 'measure-duration' | 'count-calls';

export interface WorkArguments {
  userId?: number;
  password?: string;
  payload?: unknown;
}

export class RuntimeFailure extends Error {
  constructor() {
    super('work failed');
    this.name = 'RuntimeFailure';
  }
}

export function failureFor(behaviour: Behaviour): Error | undefined {
  if (behaviour === 'throws-runtime') return new RuntimeFailure();
  if (behaviour === 'throws-not-found') return new NotFoundError();
  return undefined;
}

export type Work = (arguments_?: WorkArguments) => unknown;

export function decorate(
  kind: DecoratorKind,
  options: TracedOptions | MethodMetricOptions | MeasureDurationOptions,
  flavour: Flavour,
  behaviour: Behaviour,
  parameter: 'userId' | 'password' | 'payload' = 'userId',
): Work {
  class Holder {}
  const failure = failureFor(behaviour);
  const run = (_value?: unknown): string => {
    if (failure !== undefined) throw failure;
    return 'ok';
  };
  const implementations: Record<Flavour, Record<string, (value: never) => unknown>> = {
    sync: {
      userId: function work(userId: never) { return run(userId); },
      password: function work(password: never) { return run(password); },
      payload: function work(payload: never) { return run(payload); },
    },
    async: {
      userId: async function work(userId: never) { return run(userId); },
      password: async function work(password: never) { return run(password); },
      payload: async function work(payload: never) { return run(payload); },
    },
  };
  const renamed = (implementations[flavour] as Record<string, (value: never) => unknown>)[parameter] as (value: never) => unknown;
  Object.defineProperty(Holder.prototype, 'work', { value: renamed, writable: true, configurable: true });
  const descriptor = Object.getOwnPropertyDescriptor(Holder.prototype, 'work') as PropertyDescriptor;
  const decorator =
    kind === 'traced'
      ? Traced(options as TracedOptions)
      : kind === 'traced-root'
        ? TracedRoot(options as TracedOptions)
        : kind === 'measure-duration'
          ? MeasureDuration(options as MeasureDurationOptions)
          : CountCalls(options as MethodMetricOptions);
  const decorated = decorator(Holder.prototype, 'work', descriptor as TypedPropertyDescriptor<never>) ?? descriptor;
  Object.defineProperty(Holder.prototype, 'work', decorated);
  const instance = new Holder() as unknown as { work: (value: unknown) => unknown };
  return (arguments_ = {}) => instance.work(arguments_[parameter]);
}

@TracedClass()
export class TracedService {
  publicMethod(): string {
    return 'public';
  }

  _privateMethod(): string {
    return 'private';
  }

  static Nested = class Nested {};
}

export const SENTINEL = 'bdd.sentinel';

export interface FunctionUnderTest {
  call: Work;
  spanName: string;
  metricName: string;
  kind: string;
}

export interface Ambient {
  span: Span;
  context: Context;
}

export function functionUnderTest(world: ScenarioContext): FunctionUnderTest {
  return world.require<FunctionUnderTest>('function-under-test');
}

export function startAmbient(world: ScenarioContext): Ambient {
  const span = trace.getTracer('bdd-ambient').startSpan('ambient-parent');
  const ambient = { span, context: trace.setSpan(context.active(), span) };
  world.store('ambient', ambient);
  world.onCleanup(() => span.end());
  return ambient;
}

export async function reconfigure(world: ScenarioContext, overrides: Partial<OtelConfigSection>): Promise<CollectorSession> {
  await shutdownObservability();
  world.store('otel-settled', false);
  return startCollectorTelemetry(world, overrides);
}

export async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

export async function exportAndSettle(world: ScenarioContext): Promise<void> {
  if (world.get('otel-settled') === true) return;
  const { config, service } = session(world);
  if (!config.IS_ENABLED) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    world.store('otel-settled', true);
    return;
  }
  const sentinel = config.METRICS_ENABLED;
  if (sentinel) new Metrics({ config }).counter(SENTINEL).add(1);
  await shutdownObservability();
  if (sentinel) {
    await waitForSignal('metrics', () => metricsOf(service), (items) => items.some((item) => item.name === SENTINEL));
  }
  world.store('otel-settled', true);
}

export interface Capture {
  stream: Writable;
  lines(): Array<Record<string, unknown>>;
}

export function createCapture(): Capture {
  const written: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      written.push(String(chunk));
      callback();
    },
  });
  return {
    stream,
    lines: () => written.flatMap((chunk) => chunk.split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as Record<string, unknown>)),
  };
}

export function startMemory(world: ScenarioContext, overrides: Partial<OtelConfigSection> = {}): InMemoryTelemetry {
  const existing = world.get<InMemoryTelemetry>('memory-telemetry');
  if (existing !== undefined) return existing;
  const telemetry = new InMemoryTelemetry({ INSTRUMENTATIONS: [], ...overrides });
  telemetry.start();
  world.store('memory-telemetry', telemetry);
  world.onCleanup(() => telemetry.stop());
  return telemetry;
}

export function memory(world: ScenarioContext): InMemoryTelemetry {
  return world.require<InMemoryTelemetry>('memory-telemetry');
}

export function pathValue(record: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>((current, key) => (current as Record<string, unknown> | undefined)?.[key], record);
}

const run = promisify(execFile);
const root = resolve(import.meta.dirname, '..');

export const FIXTURES = {
  http: resolve(root, 'packages/observability/test/fixtures/app.mjs'),
  nest: resolve(root, 'packages/observability/test/fixtures/nest-app.mjs'),
  propagation: resolve(root, 'features/otel_apps/nest_propagation_app.mjs'),
  grpcTrace: resolve(root, 'features/otel_apps/grpc_trace_app.mjs'),
  adapterSpans: resolve(root, 'features/otel_apps/adapter_spans_app.mjs'),
} as const;

export interface ChildRun {
  service: string;
  stdout: string;
  stderr: string;
}

export async function runFixture(
  fixture: keyof typeof FIXTURES,
  environment: Record<string, string>,
  options: { service?: string; enabled?: boolean } = {},
): Promise<ChildRun> {
  const service = options.service ?? uniqueName('archinest-child');
  const enabled = options.enabled ?? true;
  const { stdout, stderr } = await run(process.execPath, [FIXTURES[fixture]], {
    cwd: root,
    timeout: 90_000,
    env: {
      PATH: process.env['PATH'] ?? '',
      OTEL__IS_ENABLED: String(enabled),
      OTEL__SERVICE_NAME: service,
      OTEL__PROTOCOL: 'http/json',
      OTEL__OTLP_ENDPOINT: environment['OTEL__OTLP_ENDPOINT'] ?? collectorEndpoint(OtlpProtocol.HttpJson),
      OTEL__TRACES_SAMPLER: 'always_on',
      OTEL__RESOURCE_DETECTORS: '',
      ...environment,
    },
  });
  return { service, stdout, stderr };
}


export async function createRequestContext(world: ScenarioContext): Promise<RequestContext> {
  const moduleRef = await Test.createTestingModule({
    imports: [ClsModule.forRoot({ global: true })],
    providers: [RequestContext],
  }).compile();
  await moduleRef.init();
  world.onCleanup(() => moduleRef.close());
  return moduleRef.get(RequestContext);
}

export interface HttpResult {
  status: number;
  headers: Headers;
  body: unknown;
}

export async function listen(world: ScenarioContext, app: INestApplication): Promise<void> {
  await app.listen(0, 'localhost');
  const { port } = app.getHttpServer().address() as { port: number };
  world.store('http-base', `http://localhost:${port}`);
  world.onCleanup(() => app.close());
}

export async function request(world: ScenarioContext, path: string, headers: Record<string, string> = {}): Promise<HttpResult> {
  const response = await fetch(`${world.require<string>('http-base')}${path}`, { headers });
  const text = await response.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text) as unknown;
  } catch {
    body = text;
  }
  const result = { status: response.status, headers: response.headers, body };
  world.store('http-result', result);
  return result;
}


@Controller('orders')
class OrdersController {
  constructor(
    @Inject(RequestContext) private readonly requests: RequestContext,
    @Inject(StructuredLogger) private readonly logger: StructuredLogger,
  ) {}

  @Get(':id')
  show(@Param('id') id: string): { id: string; requestId: string | undefined } {
    this.requests.setActor({ id: 'user-9', type: 'user' });
    this.logger.log({ message: 'showing order', id, password: 'hunter2' });
    if (id === '404') throw new NotFoundError({ id });
    if (id === '500') throw new InternalError({ id });
    return { id, requestId: this.requests.requestId };
  }
}

@Controller('health')
class HealthLikeController {
  @Get()
  ok(): string {
    return 'ok';
  }
}

@Module({
  controllers: [OrdersController, HealthLikeController],
  providers: [{ provide: APP_FILTER, useClass: DomainExceptionFilter }],
})
class OrdersModule {}

export type OrdersAppOptions = Partial<Pick<ObservabilityModuleForRootOptions, 'tracingInterceptor' | 'httpMetricsInterceptor' | 'httpMetricsPrefix' | 'requestIdHeader'>>;

export async function startOrdersApp(world: ScenarioContext, options: OrdersAppOptions = {}): Promise<INestApplication> {
  const telemetry = startMemory(world, { EXCLUDED_URLS: ['^/health'] });
  const capture: Capture = createCapture();
  world.store('log-capture', capture);
  const logging = new LoggingConfigSection();
  logging.LEVEL = LogLevel.Debug;
  const moduleRef = await Test.createTestingModule({
    imports: [
      ObservabilityModule.forRoot({ config: telemetry.config, logging, logDestination: capture.stream, startSdk: false, ...options }),
      OrdersModule,
    ],
  }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  app.useLogger(app.get(StructuredLogger));
  await listen(world, app);
  return app;
}
