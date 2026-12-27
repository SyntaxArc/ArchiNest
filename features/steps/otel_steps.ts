import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { createServer } from 'node:net';
import type { AddressInfo, Server } from 'node:net';
import { Given, Then, When } from '@cucumber/cucumber';
import { context, metrics as metricsApi, trace } from '@opentelemetry/api';
import type { MeterProvider, Span } from '@opentelemetry/api';
import { InternalError, LogLevel, MetricsExporter, NotFoundError, OtelConfigSection, OtlpProtocol, TracesSampler } from '@archinest/core';
import { DEFAULT_REQUEST_ID_HEADER, HealthModule, HealthService, MemoryHealthIndicator, Metrics, ObservabilityHealthIndicator, ObservabilityModule, ObservabilityService, RequestContext, StructuredLogger, TcpHealthIndicator, TraceClass, applyStandardEnv, countCalls, measureDuration, traceSpan, createResource, createStructuredLogger, currentRequestContext, errorType, flushObservability, getObservability, healthIndicator, isHandledClientError, isObservabilityStarted, isSensitiveKey, loadObservabilityConfig, parseSentryDsn, pickRequestId, recordSpanError, redactHeaders, redactSensitive, redactUrl, resolveOtlpTarget, resolveService, sentryAuthHeader, sentryOtlpUrl, shutdownObservability, startObservability } from '@archinest/observability';
import type { HealthIndicator, HealthReport, ObservabilityHandle, ObservabilityStatus, OtlpTarget, Signal, StructuredLoggerOptions } from '@archinest/observability';
import { HttpException, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { attributeValue, collectorEndpoint, logsOf, metricsOf, session, spansOf, startCollectorTelemetry, waitForSignal } from '../shared_telemetry_stack.js';
import type { MetricJson, SpanJson } from '../shared_telemetry_stack.js';
import { TracedService, createCapture, createRequestContext, decorate, exportAndSettle, functionUnderTest, listen, memory, pathValue, reconfigure, request, runFixture, startAmbient, startMemory, startOrdersApp } from '../test_helpers_otel.js';
import { freePort } from '../../test-support/free-port.js';
import type { Ambient, Behaviour, Capture, ChildRun, DecoratorKind, Flavour, HttpResult, OrdersAppOptions } from '../test_helpers_otel.js';
import { captureError, eventually, sleep } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';

function register(
  world: ScenarioContext,
  kind: DecoratorKind,
  flavour: Flavour,
  behaviour: Behaviour,
  options: Record<string, unknown>,
  parameter: 'userId' | 'password' | 'payload' = 'userId',
): void {
  const name = options['name'] as string | undefined;
  world.store('function-under-test', {
    call: decorate(kind, options, flavour, behaviour, parameter),
    spanName: name ?? 'Holder.work',
    metricName: name ?? '',
    kind,
  });
}

async function invoke(world: ScenarioContext, args: Record<string, unknown> = {}): Promise<void> {
  const target = functionUnderTest(world);
  const ambient = world.get<Ambient>('ambient');
  const run = (): unknown => target.call(args);
  const outcome = await captureError(async () => {
    const result = ambient === undefined || target.kind !== 'traced-root' ? run() : context.with(ambient.context, run);
    world.store('result', await result);
  });
  world.store('error', outcome);
}

Given('OpenTelemetry is configured with the collector', function (this: ScenarioContext) {
  startCollectorTelemetry(this);
});

Given('OpenTelemetry is configured with the collector over {string}', async function (this: ScenarioContext, protocol: string) {
  await reconfigure(this, { PROTOCOL: protocol } as Partial<OtelConfigSection>);
});

Given('a/an {word} function decorated with TraceSpan named {string}', function (this: ScenarioContext, flavour: Flavour, name: string) {
  register(this, 'traced', flavour, 'returns', { name });
});

Given('a sync function decorated with TraceSpan that captures arg {string}', function (this: ScenarioContext, argument: string) {
  register(this, 'traced', 'sync', 'returns', { captureArgs: [argument] }, argument as 'userId' | 'password');
});

Given('a sync function decorated with TraceSpan that captures a payload with a circular reference', function (this: ScenarioContext) {
  register(this, 'traced', 'sync', 'returns', { captureArgs: ['payload'] }, 'payload');
});

Given('a sync function decorated with TraceSpan that raises an error', function (this: ScenarioContext) {
  register(this, 'traced', 'sync', 'throws-runtime', {});
});

Given('a sync function decorated with TraceSpan that raises NotFoundError', function (this: ScenarioContext) {
  register(this, 'traced', 'sync', 'throws-not-found', {});
});

Given('a sync function decorated with TraceSpan and static attribute password {string}', function (this: ScenarioContext, password: string) {
  register(this, 'traced', 'sync', 'returns', { attributes: { password } });
});

Given('a sync function decorated with TraceRoot named {string}', function (this: ScenarioContext, name: string) {
  register(this, 'traced-root', 'sync', 'returns', { name });
});

Given('a/an {word} function decorated with MeasureDuration named {string}', function (this: ScenarioContext, flavour: Flavour, name: string) {
  register(this, 'measure-duration', flavour, 'returns', { name });
});

Given('a sync function decorated with MeasureDuration named {string} that raises NotFoundError', function (this: ScenarioContext, name: string) {
  register(this, 'measure-duration', 'sync', 'throws-not-found', { name });
});

Given('a sync function decorated with MeasureDuration named {string} that raises an error', function (this: ScenarioContext, name: string) {
  register(this, 'measure-duration', 'sync', 'throws-runtime', { name });
});

Given('a/an {word} function decorated with CountCalls named {string}', function (this: ScenarioContext, flavour: Flavour, name: string) {
  register(this, 'count-calls', flavour, 'returns', { name });
});

Given('an ambient parent span is active', function (this: ScenarioContext) {
  startAmbient(this);
});

Given('a class decorated with TraceClass', function (this: ScenarioContext) {
  this.store('traced-service', new TracedService());
});

When('I apply {word} to an async function and call it', async function (this: ScenarioContext, decorator: string) {
  const kinds: Record<string, DecoratorKind> = {
    MeasureDuration: 'measure-duration',
    CountCalls: 'count-calls',
    TraceSpan: 'traced',
    TraceRoot: 'traced-root',
  };
  const kind = kinds[decorator] as DecoratorKind;
  register(this, kind, 'async', 'returns', { name: `bdd.outline.${decorator}`.toLowerCase() });
  await invoke(this, { userId: 1 });
});

When('I call the traced/measured/counted sync/async function', async function (this: ScenarioContext) {
  await invoke(this, { userId: 1 });
});

When('I call the traced/measured/counted sync/async function and it fails', async function (this: ScenarioContext) {
  await invoke(this, { userId: 1 });
});

When('I call the traced sync function with userId {int}', async function (this: ScenarioContext, userId: number) {
  await invoke(this, { userId });
});

When('I call the traced sync function with password {string}', async function (this: ScenarioContext, password: string) {
  await invoke(this, { password });
});

When('I call the traced sync function with a circular payload', async function (this: ScenarioContext) {
  const payload: Record<string, unknown> = { name: 'loop' };
  payload['self'] = payload;
  await invoke(this, { payload });
});

When('I call the traced sync function with an unserializable payload', async function (this: ScenarioContext) {
  const payload = {
    toJSON(): never {
      throw new Error('cannot serialize');
    },
  };
  await invoke(this, { payload });
});

When('I call the traced root function under the ambient parent', async function (this: ScenarioContext) {
  await invoke(this, { userId: 1 });
});

When('I call the public method and the private method on the traced class', function (this: ScenarioContext) {
  const service = this.require<TracedService>('traced-service');
  service.publicMethod();
  service._privateMethod();
});

Given('an active recording span named {string}', function (this: ScenarioContext, name: string) {
  this.store('manual-span', trace.getTracer('bdd').startSpan(name));
  this.store('function-under-test', { call: () => undefined, spanName: name, metricName: '', kind: 'manual' });
});

When('I capture an exception on the current span', function (this: ScenarioContext) {
  const span = this.require<Span>('manual-span');
  recordSpanError(span, new Error('manual failure'));
  span.end();
});

Then('the decorated function should return its result', function (this: ScenarioContext) {
  assert.equal(this.require<unknown>('result'), 'ok');
});

function statusName(span: SpanJson): string {
  const code = span.status?.code ?? 0;
  if (code === 2 || code === 'STATUS_CODE_ERROR') return 'ERROR';
  if (code === 1 || code === 'STATUS_CODE_OK') return 'OK';
  return 'UNSET';
}

async function spanNamed(world: ScenarioContext, name: string): Promise<SpanJson> {
  await exportAndSettle(world);
  const { service } = session(world);
  const spans = await waitForSignal('traces', () => spansOf(service), (items) => items.some((span) => span.name === name));
  return spans.find((span) => span.name === name) as SpanJson;
}

async function recorded(world: ScenarioContext): Promise<SpanJson> {
  return spanNamed(world, functionUnderTest(world).spanName);
}

async function metricNamed(world: ScenarioContext, name: string): Promise<MetricJson> {
  await exportAndSettle(world);
  const { service } = session(world);
  const metrics = await waitForSignal('metrics', () => metricsOf(service), (items) => items.some((metric) => metric.name === name));
  return metrics.find((metric) => metric.name === name) as MetricJson;
}

Then('a span named {string} should be recorded', async function (this: ScenarioContext, name: string) {
  assert.equal((await spanNamed(this, name)).name, name);
});

Then('no span named {string} should be recorded', async function (this: ScenarioContext, name: string) {
  await exportAndSettle(this);
  const spans = spansOf(session(this).service);
  assert.equal(spans.some((span) => span.name === name), false, `unexpected span ${name}`);
});

Then('no spans should be recorded for the service', async function (this: ScenarioContext) {
  await exportAndSettle(this);
  assert.deepEqual(spansOf(session(this).service).map((span) => span.name), []);
});

Then('the recorded span should have attribute {string} equal to {int}', async function (this: ScenarioContext, key: string, expected: number) {
  assert.equal(attributeValue((await recorded(this)).attributes, key), expected);
});

Then('the recorded span should have attribute {string} equal to {string}', async function (this: ScenarioContext, key: string, expected: string) {
  assert.equal(attributeValue((await recorded(this)).attributes, key), expected);
});

Then('the recorded span attribute {string} should end with {string}', async function (this: ScenarioContext, key: string, suffix: string) {
  const value = attributeValue((await recorded(this)).attributes, key);
  assert.ok(typeof value === 'string' && value.endsWith(suffix), `${key} was ${String(value)}`);
});

Then('the recorded span should not have attribute {string}', async function (this: ScenarioContext, key: string) {
  assert.equal(attributeValue((await recorded(this)).attributes, key), undefined);
});

Then('the recorded span status should be {word}', async function (this: ScenarioContext, status: string) {
  assert.equal(statusName(await recorded(this)), status);
});

Then('the recorded span should include an exception event', async function (this: ScenarioContext) {
  const events = (await recorded(this)).events ?? [];
  assert.ok(events.some((event) => event.name === 'exception'));
});

Then('the recorded span should have exactly {int} exception event(s)', async function (this: ScenarioContext, count: number) {
  const events = (await recorded(this)).events ?? [];
  assert.equal(events.filter((event) => event.name === 'exception').length, count);
});

Then('the root span trace id should differ from the ambient parent trace id', async function (this: ScenarioContext) {
  const span = await recorded(this);
  const ambient = this.require<Ambient>('ambient');
  assert.notEqual(span.traceId, ambient.span.spanContext().traceId);
  assert.ok(span.parentSpanId === undefined || span.parentSpanId === '');
  assert.ok((span.links ?? []).some((link) => link.spanId === ambient.span.spanContext().spanId));
});

Then('the recorded span should be a child of the ambient parent span', async function (this: ScenarioContext) {
  const span = await recorded(this);
  const ambient = this.get<Ambient>('ambient') ?? startAmbient(this);
  assert.equal(span.traceId, ambient.span.spanContext().traceId);
});

Then('a histogram metric named {string} should have datapoints', async function (this: ScenarioContext, name: string) {
  const metric = await metricNamed(this, name);
  assert.ok(metric.dataPoints.length > 0);
  assert.ok(metric.dataPoints.every((point) => Number(point.count) >= 1));
});

Then('a counter metric named {string} should have datapoints', async function (this: ScenarioContext, name: string) {
  assert.ok((await metricNamed(this, name)).dataPoints.length > 0);
});

Then('a histogram metric named {string} should have status {string}', async function (this: ScenarioContext, name: string, status: string) {
  const metric = await metricNamed(this, name);
  assert.ok(metric.dataPoints.some((point) => attributeValue(point.attributes, 'status') === status));
});

Then('a histogram metric named {string} should not have an error type', async function (this: ScenarioContext, name: string) {
  const metric = await metricNamed(this, name);
  assert.ok(metric.dataPoints.every((point) => attributeValue(point.attributes, 'error.type') === undefined));
});

Then('a histogram metric named {string} should have error type {string}', async function (this: ScenarioContext, name: string, type: string) {
  const metric = await metricNamed(this, name);
  assert.ok(metric.dataPoints.some((point) => attributeValue(point.attributes, 'error.type') === type));
});

Then('a counter metric named {string} should have status {string}', async function (this: ScenarioContext, name: string, status: string) {
  const metric = await metricNamed(this, name);
  assert.ok(metric.dataPoints.some((point) => attributeValue(point.attributes, 'status') === status));
});

const SERVER = [2, 'SPAN_KIND_SERVER'];
const CLIENT = [3, 'SPAN_KIND_CLIENT'];

function child(world: ScenarioContext): ChildRun {
  return world.require<ChildRun>('child-run');
}

function ofKind(spans: SpanJson[], kinds: Array<number | string>): SpanJson | undefined {
  return spans.find((span) => span.kind !== undefined && kinds.includes(span.kind));
}

When('I run the plain HTTP fixture application with instrumentations {string}', async function (this: ScenarioContext, instrumentations: string) {
  this.store('child-run', await runFixture('http', { OTEL__INSTRUMENTATIONS: instrumentations, OTEL__EXCLUDED_URLS: '^/health' }));
});

When('I run the plain HTTP fixture application while OpenTelemetry is disabled', async function (this: ScenarioContext) {
  this.store('child-run', await runFixture('http', {}, { enabled: false }));
});

When('I run the Nest fixture application with logs exported', async function (this: ScenarioContext) {
  const run = await runFixture('nest', { OTEL__LOGS_EXPORTER: 'otlp', LOGGING__JSON: 'true' });
  this.store('child-run', run);
  const lines = run.stdout.trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>);
  this.store('nest-response', lines.find((line) => line['status'] !== undefined));
  this.store('nest-log', lines.find((line) => line['message'] === 'order requested'));
});

Then('the fixture collector output should hold a server span and a client span in one trace', async function (this: ScenarioContext) {
  const { service, stdout } = child(this);
  assert.equal(stdout.trim(), 'done');
  const spans = await waitForSignal('traces', () => spansOf(service), (items) => ofKind(items, SERVER) !== undefined && ofKind(items, CLIENT) !== undefined);
  const server = ofKind(spans, SERVER) as SpanJson;
  const client = ofKind(spans, CLIENT) as SpanJson;
  assert.equal(attributeValue(server.attributes, 'http.request.method'), 'GET');
  assert.equal(server.traceId, client.traceId);
  assert.equal(server.parentSpanId, client.spanId);
});

Then('the fixture collector output should not hold the excluded path {string}', async function (this: ScenarioContext, path: string) {
  const { service } = child(this);
  const spans = await waitForSignal('traces', () => spansOf(service), (items) => ofKind(items, SERVER) !== undefined);
  assert.equal(spans.some((span) => attributeValue(span.attributes, 'url.path') === path), false);
  assert.ok(spans.some((span) => attributeValue(span.attributes, 'url.path') === '/orders'));
});

Then('the fixture collector output should hold no spans', async function (this: ScenarioContext) {
  const { service, stdout } = child(this);
  assert.equal(stdout.trim(), 'done');
  await sleep(2000);
  assert.deepEqual(spansOf(service).map((span) => span.name), []);
});

Then('the Nest fixture response status should be {int}', function (this: ScenarioContext, status: number) {
  assert.equal(this.require<Record<string, unknown>>('nest-response')['status'], status);
});

Then('the Nest handler span {string} should share the trace of the server span for {string}', async function (this: ScenarioContext, handler: string, path: string) {
  const { service } = child(this);
  const spans = await waitForSignal('traces', () => spansOf(service), (items) => items.some((span) => span.name === handler));
  const server = spans.find((span) => ofKind([span], SERVER) !== undefined && attributeValue(span.attributes, 'url.path') === path) as SpanJson;
  const response = this.require<Record<string, unknown>>('nest-response');
  assert.ok(server, 'no server span for the path');
  assert.equal(spans.find((span) => span.name === handler)?.traceId, server.traceId);
  assert.equal(attributeValue(server.attributes, 'http.route'), '/orders/:id');
  assert.equal(attributeValue(server.attributes, 'request.id'), response['requestId']);
  this.store('nest-server-span', server);
});

Then('the Nest log line and the exported log record should carry the server trace id', async function (this: ScenarioContext) {
  const { service } = child(this);
  const server = this.require<SpanJson>('nest-server-span');
  const line = this.require<Record<string, unknown>>('nest-log');
  assert.equal(line['trace_id'], server.traceId);
  assert.equal(line['service'], service);
  const logs = await waitForSignal('logs', () => logsOf(service), (items) => items.some((record) => record.body?.['stringValue'] === 'order requested'));
  assert.equal(logs.find((record) => record.body?.['stringValue'] === 'order requested')?.traceId, server.traceId);
});

Then('the Nest fixture should export HTTP server duration metrics', async function (this: ScenarioContext) {
  const { service } = child(this);
  const metrics = await waitForSignal('metrics', () => metricsOf(service), (items) => items.some((metric) => metric.name === 'app.http.server.request.duration'));
  const point = metrics.find((metric) => metric.name === 'app.http.server.request.duration')?.dataPoints[0];
  assert.equal(attributeValue(point?.attributes, 'http.route'), '/orders/:id');
  assert.equal(attributeValue(point?.attributes, 'http.response.status_code'), 200);
});

const TRACE_ID = '4bf92f3577b34da6a3ce929d0e0e4736';
const SPAN_ID = '00f067aa0ba902b7';

function inboundHeaders(header: string): Record<string, string> {
  switch (header) {
    case 'traceparent':
      return { traceparent: `00-${TRACE_ID}-${SPAN_ID}-01` };
    case 'b3':
      return { b3: `${TRACE_ID}-${SPAN_ID}-1` };
    case 'x-b3-traceid':
      return { 'x-b3-traceid': TRACE_ID, 'x-b3-spanid': SPAN_ID, 'x-b3-sampled': '1' };
    default:
      throw new Error(`unknown propagation header ${header}`);
  }
}

When(
  'I send a request carrying {string} to the Nest fixture application with the propagators {string}',
  async function (this: ScenarioContext, header: string, propagators: string) {
    const run = await runFixture('propagation', {
      OTEL__PROPAGATORS: propagators,
      OTEL__INSTRUMENTATIONS: 'http,nestjs',
      INBOUND_HEADERS: JSON.stringify(inboundHeaders(header)),
    });
    this.store('propagation-run', run);
  },
);

Then('the server span of the Nest fixture application should continue the sent trace', async function (this: ScenarioContext) {
  const { service } = this.require<ChildRun>('propagation-run');
  const spans = await waitForSignal(
    'traces',
    () => spansOf(service),
    (items) => items.some((span) => attributeValue(span.attributes, 'url.path') === '/orders/5'),
  );
  const server = spans.find((span) => attributeValue(span.attributes, 'url.path') === '/orders/5') as SpanJson;
  assert.equal(server.traceId, TRACE_ID);
  assert.equal(server.parentSpanId, SPAN_ID);
});

Then('the server span of the Nest fixture application should start a new trace', async function (this: ScenarioContext) {
  const { service } = this.require<ChildRun>('propagation-run');
  const spans = await waitForSignal(
    'traces',
    () => spansOf(service),
    (items) => items.some((span) => attributeValue(span.attributes, 'url.path') === '/orders/5'),
  );
  const server = spans.find((span) => attributeValue(span.attributes, 'url.path') === '/orders/5') as SpanJson;
  assert.notEqual(server.traceId, TRACE_ID);
});

const silent = new Writable({ write: (_chunk, _encoding, callback) => callback() });

function emit(world: ScenarioContext, action: () => void): void {
  const ambient = world.get<Ambient>('ambient');
  if (ambient === undefined) action();
  else context.with(ambient.context, action);
}

Given('OpenTelemetry is reconfigured with sample ratio {float}', async function (this: ScenarioContext, ratio: number) {
  await reconfigure(this, { TRACES_SAMPLER: TracesSampler.TraceIdRatio, TRACES_SAMPLE_RATIO: ratio });
});

Given('OpenTelemetry is reconfigured with traces disabled', async function (this: ScenarioContext) {
  await reconfigure(this, { TRACES_ENABLED: false });
});

Given('OpenTelemetry is reconfigured as disabled', async function (this: ScenarioContext) {
  await reconfigure(this, { IS_ENABLED: false });
});

Given(
  'OpenTelemetry is reconfigured with service version {string}, environment {string} and resource attribute {string}',
  async function (this: ScenarioContext, version: string, environment: string, attribute: string) {
    await reconfigure(this, { SERVICE_VERSION: version, ENVIRONMENT: environment, RESOURCE_ATTRIBUTES: parsePairs(attribute, ','), SERVICE_INSTANCE_ID: 'bdd-instance' });
  },
);

Given('OpenTelemetry is reconfigured with a traces endpoint that overrides an unreachable base endpoint', async function (this: ScenarioContext) {
  await reconfigure(this, {
    OTLP_ENDPOINT: 'http://localhost:1',
    TRACES_ENDPOINT: `${collectorEndpoint(OtlpProtocol.HttpProtobuf)}/v1/traces`,
    METRICS_ENABLED: false,
    LOGS_ENABLED: false,
  });
});

Given('OpenTelemetry is reconfigured for pull-only metrics on a free port', async function (this: ScenarioContext) {
  const port = await freePort();
  this.store('pull-port', port);
  await reconfigure(this, { METRICS_EXPORTER: MetricsExporter.Pull, METRICS_PULL_HOST: 'localhost', METRICS_PULL_PORT: port });
});

Given('OpenTelemetry is reconfigured for OTLP metrics with a reserved pull port', async function (this: ScenarioContext) {
  const port = await freePort();
  this.store('pull-port', port);
  await reconfigure(this, { METRICS_PULL_HOST: 'localhost', METRICS_PULL_PORT: port });
});

When('I emit a span named {string}', function (this: ScenarioContext, name: string) {
  emit(this, () => trace.getTracer('bdd').startSpan(name).end());
});

When('I emit a span, a metric and a log record', function (this: ScenarioContext) {
  const { config, service } = session(this);
  trace.getTracer('bdd').startSpan('bdd.signal').end();
  new Metrics({ config }).counter('bdd.signal.counter').add(3, { protocol: config.PROTOCOL });
  createStructuredLogger({ otel: { enabled: true }, destination: silent }).warn('bdd signal log', { service });
});

When('I emit an INFO log message {string}', function (this: ScenarioContext, message: string) {
  emit(this, () => createStructuredLogger({ otel: { enabled: true }, destination: silent }).log(message));
});

When('I emit an INFO log message {string} with attribute {string} set to {string}', function (this: ScenarioContext, message: string, key: string, value: string) {
  emit(this, () => createStructuredLogger({ otel: { enabled: true }, destination: silent }).log(message, { [key]: value }));
});

When('I emit an error log carrying a failure', function (this: ScenarioContext) {
  createStructuredLogger({ otel: { enabled: true }, destination: silent }).error('bdd failing log', new TypeError('bad input'));
});

When('I record every metric instrument kind', function (this: ScenarioContext) {
  const { config } = session(this);
  const metrics = new Metrics({ config });
  metrics.counter('bdd.kind.counter').add(2);
  metrics.upDownCounter('bdd.kind.updown').increment();
  metrics.gauge('bdd.kind.gauge').set(7);
  metrics.histogram('bdd.kind.histogram', { unit: 's', buckets: [0.5, 1, 2] }).record(0.7);
  metrics.observableGauge('bdd.kind.observable', () => 5);
});

When('I call a measured sync function named {string}', function (this: ScenarioContext, name: string) {
  decorate('measure-duration', { name }, 'sync', 'returns')({ userId: 1 });
});

When('I force flush OpenTelemetry', async function (this: ScenarioContext) {
  await flushObservability();
});

When('I shut down OpenTelemetry twice', async function (this: ScenarioContext) {
  await shutdownObservability();
  await shutdownObservability();
});

When('I shut down OpenTelemetry once', async function () {
  await shutdownObservability();
});

Then('the collector should receive the span, the metric and the log record', async function (this: ScenarioContext) {
  await exportAndSettle(this);
  const { service } = session(this);
  const spans = await waitForSignal('traces', () => spansOf(service), (items) => items.some((span) => span.name === 'bdd.signal'));
  const metrics = await waitForSignal('metrics', () => metricsOf(service), (items) => items.some((metric) => metric.name === 'bdd.signal.counter'));
  const logs = await waitForSignal('logs', () => logsOf(service), (items) => items.length > 0);
  assert.ok(spans.length > 0 && metrics.length > 0);
  assert.equal(logs.some((record) => record.body?.['stringValue'] === 'bdd signal log'), true);
});

Then('the span {string} should reach the collector without shutting down', async function (this: ScenarioContext, name: string) {
  const { service } = session(this);
  await waitForSignal('traces', () => spansOf(service), (items) => items.some((span) => span.name === name));
  assert.equal(isObservabilityStarted(), true);
});

Then('the tracer resource should include {string} equal to {string}', async function (this: ScenarioContext, key: string, expected: string) {
  await exportAndSettle(this);
  const { service } = session(this);
  const spans = await waitForSignal('traces', () => spansOf(service), (items) => items.length > 0);
  assert.equal(attributeValue(spans[0]?.resourceAttributes, key), expected);
});

Then('a metric named {string} should be exported', async function (this: ScenarioContext, name: string) {
  await exportAndSettle(this);
  const { service } = session(this);
  const metrics = await waitForSignal('metrics', () => metricsOf(service), (items) => items.some((metric) => metric.name === name));
  assert.ok(metrics.some((metric) => metric.name === name && metric.dataPoints.length > 0));
});

Then('the exported histogram {string} should use bucket bounds {string}', async function (this: ScenarioContext, name: string, bounds: string) {
  await exportAndSettle(this);
  const { service } = session(this);
  const metrics = await waitForSignal('metrics', () => metricsOf(service), (items) => items.some((metric) => metric.name === name));
  const point = metrics.find((metric) => metric.name === name)?.dataPoints[0];
  assert.deepEqual(point?.explicitBounds, bounds.split(',').map(Number));
});

Then('a log record containing {string} should be exported', async function (this: ScenarioContext, message: string) {
  await exportAndSettle(this);
  const { service } = session(this);
  const logs = await waitForSignal('logs', () => logsOf(service), (items) => items.some((record) => record.body?.['stringValue'] === message));
  assert.ok(logs.length > 0);
});

Then('the log record {string} should have attribute {string} equal to {string}', async function (this: ScenarioContext, message: string, key: string, expected: string) {
  await exportAndSettle(this);
  const { service } = session(this);
  const logs = await waitForSignal('logs', () => logsOf(service), (items) => items.some((record) => record.body?.['stringValue'] === message));
  const record = logs.find((item) => item.body?.['stringValue'] === message);
  assert.equal(attributeValue(record?.attributes, key), expected);
});

Then('the log record {string} should have severity {string}', async function (this: ScenarioContext, message: string, severity: string) {
  await exportAndSettle(this);
  const { service } = session(this);
  const logs = await waitForSignal('logs', () => logsOf(service), (items) => items.some((record) => record.body?.['stringValue'] === message));
  assert.equal(logs.find((item) => item.body?.['stringValue'] === message)?.severityText, severity);
});

Then('the log record {string} should carry the ambient parent trace id and span id', async function (this: ScenarioContext, message: string) {
  await exportAndSettle(this);
  const { service } = session(this);
  const logs = await waitForSignal('logs', () => logsOf(service), (items) => items.some((record) => record.body?.['stringValue'] === message));
  const record = logs.find((item) => item.body?.['stringValue'] === message);
  const ambient = this.get<Ambient>('ambient') ?? startAmbient(this);
  assert.equal(record?.traceId, ambient.span.spanContext().traceId);
  assert.equal(record?.spanId, ambient.span.spanContext().spanId);
});

Then('OpenTelemetry should not be started', function (this: ScenarioContext) {
  assert.equal(isObservabilityStarted(), false);
  assert.equal(getObservability(), undefined);
});

Then('OpenTelemetry should report that it is not started', function (this: ScenarioContext) {
  assert.equal(isObservabilityStarted(), false);
  assert.equal(startObservability(session(this).config).started, false);
});

Then('starting OpenTelemetry again should return the running handle', function (this: ScenarioContext) {
  const running = getObservability();
  assert.ok(running?.started);
  assert.equal(startObservability(session(this).config), running);
});

Then('the {word} target should use protocol {string} and path {string}', function (this: ScenarioContext, signal: 'traces' | 'metrics' | 'logs', protocol: string, path: string) {
  const target = getObservability()?.targets[signal];
  assert.equal(target?.protocol, protocol);
  assert.equal(new URL(target?.url ?? 'http://invalid').pathname, path);
});

Then('the {word} target should come from {string}', function (this: ScenarioContext, signal: 'traces' | 'metrics' | 'logs', source: string) {
  assert.equal(getObservability()?.targets[signal]?.source, source);
});

Then('the metrics pull scrape endpoint should return 200 containing {string}', async function (this: ScenarioContext, text: string) {
  const port = this.require<number>('pull-port');
  const body = await eventually(async () => {
    const response = await fetch(`http://localhost:${port}/metrics`);
    const content = await response.text();
    return response.status === 200 && content.includes(text) ? content : undefined;
  }, { description: 'the scrape endpoint' });
  assert.ok(body.includes(text));
});

Then('the metrics pull scrape port should refuse connections', async function (this: ScenarioContext) {
  const port = this.require<number>('pull-port');
  await assert.rejects(fetch(`http://localhost:${port}/metrics`));
});

type Method = 'log' | 'error' | 'warn' | 'debug' | 'verbose' | 'fatal';

const LEVEL_NAMES: Record<string, LogLevel> = {
  trace: LogLevel.Trace,
  debug: LogLevel.Debug,
  info: LogLevel.Info,
  warn: LogLevel.Warn,
  error: LogLevel.Error,
  fatal: LogLevel.Fatal,
};

function logger(world: ScenarioContext): StructuredLogger {
  return world.require<StructuredLogger>('structured-logger');
}

function capture(world: ScenarioContext): Capture {
  return world.require<Capture>('log-capture');
}

function build(world: ScenarioContext, options: StructuredLoggerOptions): void {
  const output = createCapture();
  world.store('log-capture', output);
  world.store('structured-logger', createStructuredLogger({ destination: output.stream, ...options }));
}

function lastLine(world: ScenarioContext): Record<string, unknown> {
  const lines = capture(world).lines();
  const line = lines[lines.length - 1];
  assert.ok(line, 'no log line was written');
  return line;
}

Given('a structured logger writing JSON', function (this: ScenarioContext) {
  build(this, {});
});

Given('a structured logger with level {word}', function (this: ScenarioContext, level: string) {
  build(this, { level: LEVEL_NAMES[level] as LogLevel });
});

Given('a structured logger with base fields service {string} and version {string}', function (this: ScenarioContext, service: string, version: string) {
  build(this, { base: { service, version } });
});

Given('a structured logger redacting fields {string} with censor {string}', function (this: ScenarioContext, fields: string, censor: string) {
  build(this, { redact: { fields: fields.split(','), censor } });
});

Given('a structured logger exporting to OpenTelemetry from level {word}', function (this: ScenarioContext, level: string) {
  startMemory(this);
  build(this, { level: LogLevel.Debug, otel: { enabled: true, level: LEVEL_NAMES[level] as LogLevel } });
});

Given('a structured logger that also exports to OpenTelemetry', function (this: ScenarioContext) {
  startMemory(this);
  build(this, { otel: { enabled: true } });
});

Given('OpenTelemetry records in memory', function (this: ScenarioContext) {
  startMemory(this);
});

Given('a request context service', async function (this: ScenarioContext) {
  this.store('request-context', await createRequestContext(this));
});

When('I log {string} with the {word} method', function (this: ScenarioContext, message: string, method: Method) {
  logger(this)[method](message);
});

When('I log {string} with context {string}', function (this: ScenarioContext, message: string, context: string) {
  logger(this).log(message, context);
});

When('I log {string} followed by the number {int}', function (this: ScenarioContext, message: string, extra: number) {
  logger(this).log(message, extra);
});

When('I log the object message {string} with attribute {string} set to {int}', function (this: ScenarioContext, message: string, key: string, value: number) {
  logger(this).log({ message, [key]: value });
});

When('I log {string} with attribute {string} set to {string}', function (this: ScenarioContext, message: string, key: string, value: string) {
  logger(this).log(message, { [key]: value });
});

When('I log {string} with a nested header {string} set to {string}', function (this: ScenarioContext, message: string, header: string, value: string) {
  logger(this).log(message, { request: { headers: { [header]: value, accept: 'json' } } });
});

When('I log an error {string} carrying a TypeError {string}', function (this: ScenarioContext, message: string, reason: string) {
  logger(this).error(message, new TypeError(reason));
});

When('I log the failure {string} with the stack text {string} and context {string}', function (this: ScenarioContext, message: string, stack: string, context: string) {
  logger(this).error(message, stack, context);
});

When('I replace the enabled log levels with {string}', function (this: ScenarioContext, levels: string) {
  logger(this).setLogLevels(levels.split(',') as Method[]);
});

When('I create a child logger with binding {string} set to {string}', function (this: ScenarioContext, key: string, value: string) {
  this.store('structured-logger', logger(this).child({ [key]: value }));
});

When('I log {string} inside a request context with id {string} and actor {string}', function (this: ScenarioContext, message: string, requestId: string, actor: string) {
  const requests = this.require<RequestContext>('request-context');
  requests.run(() => {
    requests.setAttribute('tenant', 'acme');
    logger(this).log(message);
  }, { requestId, actor: { id: actor, type: 'user' } });
});

When('I log {string} while the span {string} is active', function (this: ScenarioContext, message: string, name: string) {
  const span = trace.getTracer('bdd').startSpan(name);
  this.store('active-span', span);
  context.with(trace.setSpan(context.active(), span), () => logger(this).log(message));
  span.end();
});

Then('the last log line should have field {string} equal to {string}', function (this: ScenarioContext, path: string, expected: string) {
  assert.equal(String(pathValue(lastLine(this), path)), expected);
});

Then('the last log line should have field {string} equal to the number {int}', function (this: ScenarioContext, path: string, expected: number) {
  assert.equal(pathValue(lastLine(this), path), expected);
});

Then('the last log line should not have field {string}', function (this: ScenarioContext, path: string) {
  assert.equal(pathValue(lastLine(this), path), undefined);
});

Then('the last log line should have a field {string} that matches {string}', function (this: ScenarioContext, path: string, pattern: string) {
  assert.match(String(pathValue(lastLine(this), path)), new RegExp(pattern));
});

Then('the number of written log lines should be {int}', function (this: ScenarioContext, count: number) {
  assert.equal(capture(this).lines().length, count);
});

Then('the log level {word} should be enabled', function (this: ScenarioContext, level: Method) {
  assert.equal(logger(this).isLevelEnabled(level), true);
});

Then('the log level {word} should be disabled', function (this: ScenarioContext, level: Method) {
  assert.equal(logger(this).isLevelEnabled(level), false);
});

Then('the last log line should carry the trace and span ids of the active span', function (this: ScenarioContext) {
  const ids = this.require<{ spanContext(): { traceId: string; spanId: string } }>('active-span').spanContext();
  const line = lastLine(this);
  assert.equal(line['trace_id'], ids.traceId);
  assert.equal(line['span_id'], ids.spanId);
  assert.equal(line['trace_flags'], '01');
});

Then('the OpenTelemetry log records should be {string}', function (this: ScenarioContext, bodies: string) {
  const expected = bodies === '' ? [] : bodies.split(',');
  assert.deepEqual(memory(this).logRecords.map((record) => record.body), expected);
});

Then('the OpenTelemetry log record {string} should have severity {string}', function (this: ScenarioContext, message: string, severity: string) {
  assert.equal(memory(this).logRecords.find((record) => record.body === message)?.severityText, severity);
});

Then('the OpenTelemetry log record {string} should have attribute {string} equal to {string}', function (this: ScenarioContext, message: string, key: string, expected: string) {
  assert.equal(memory(this).logRecords.find((record) => record.body === message)?.attributes[key], expected);
});

Then('the OpenTelemetry log record {string} should have an exception stack trace', function (this: ScenarioContext, message: string) {
  const stack = memory(this).logRecords.find((record) => record.body === message)?.attributes['exception.stacktrace'];
  assert.ok(typeof stack === 'string' && stack.includes('TypeError'));
});

function service(world: ScenarioContext): RequestContext {
  return world.require<RequestContext>('request-context');
}

When('I pick a request id from the header value {string}', function (this: ScenarioContext, header: string) {
  this.store('picked-id', pickRequestId(header));
});

When('I pick a request id from the header list {string}', function (this: ScenarioContext, headers: string) {
  this.store('picked-id', pickRequestId(headers.split(',')));
});

When('I pick a request id from a missing header', function (this: ScenarioContext) {
  this.store('picked-id', pickRequestId(undefined));
});

When('I set an actor outside a request context', async function (this: ScenarioContext) {
  this.store('error', await captureError(() => service(this).setActor({ id: 'user-1' })));
});

When('I set an attribute outside a request context', async function (this: ScenarioContext) {
  this.store('error', await captureError(() => service(this).setAttribute('tenant', 'acme')));
});

When('I run inside a request context seeded with id {string} and actor {string}', function (this: ScenarioContext, requestId: string, actor: string) {
  service(this).run(() => {
    service(this).setAttribute('tenant', 'acme');
    this.store('snapshot', service(this).snapshot());
    this.store('ambient-snapshot', currentRequestContext());
    this.store('inner-id', service(this).run(() => service(this).requestId, { requestId: 'ignored-inner' }));
    this.store('inside-active', service(this).isActive);
  }, { requestId, actor: { id: actor, type: 'service' } });
});

Then('the picked request id should be {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(this.require<string>('picked-id'), expected);
});

Then('the picked request id should be a generated UUID', function (this: ScenarioContext) {
  assert.match(this.require<string>('picked-id'), /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
});

Then('the default request id header should be {string}', function (this: ScenarioContext, header: string) {
  assert.equal(DEFAULT_REQUEST_ID_HEADER, header);
});

Then('the request context should be inactive with no request id, actor or snapshot', function (this: ScenarioContext) {
  const requests = service(this);
  assert.equal(requests.isActive, false);
  assert.equal(requests.requestId, undefined);
  assert.equal(requests.actor, undefined);
  assert.deepEqual(requests.snapshot(), {});
  assert.deepEqual(currentRequestContext(), {});
});

Then('the context error should mention {string}', function (this: ScenarioContext, text: string) {
  const error = this.get('error');
  assert.ok(error instanceof Error);
  assert.ok(error.message.includes(text), error.message);
});

Then('the request context snapshot should hold request id {string}, actor id {string}, actor type {string} and tenant {string}', function (this: ScenarioContext, id: string, actor: string, type: string, tenant: string) {
  assert.deepEqual(this.require('snapshot'), { request_id: id, actor_id: actor, actor_type: type, tenant });
  assert.deepEqual(this.require('ambient-snapshot'), this.require('snapshot'));
  assert.equal(this.require('inside-active'), true);
});

Then('a nested run should keep the outer request id {string}', function (this: ScenarioContext, id: string) {
  assert.equal(this.require('inner-id'), id);
});

type Probe = 'up' | 'down' | 'false' | 'void' | 'throwing' | 'slow';
type Group = 'liveness' | 'readiness';

function probeFor(behaviour: Probe): () => unknown {
  switch (behaviour) {
    case 'up':
      return () => ({ status: 'up', details: { answered: 1 } });
    case 'down':
      return () => ({ status: 'down' });
    case 'false':
      return () => false;
    case 'void':
      return () => undefined;
    case 'throwing':
      return () => {
        throw new TypeError('connection refused');
      };
    case 'slow':
      return async () => {
        await sleep(400);
        return true;
      };
  }
}

function indicators(world: ScenarioContext, group: Group): HealthIndicator[] {
  const key = `health-${group}`;
  if (!world.has(key)) world.store(key, []);
  return world.require<HealthIndicator[]>(key);
}

function report(world: ScenarioContext): HealthReport {
  return world.require<HealthReport>('health-report');
}

interface Listener {
  port: number;
  close(): Promise<void>;
}

function listening(world: ScenarioContext): Promise<Listener> {
  const server: Server = createServer();
  const close = (): Promise<void> => (server.listening ? new Promise<void>((resolve) => server.close(() => resolve())) : Promise.resolve());
  world.onCleanup(close);
  return new Promise((resolve) => {
    server.listen(0, 'localhost', () => resolve({ port: (server.address() as AddressInfo).port, close }));
  });
}

Given('a {word} indicator {string} that is {word}', function (this: ScenarioContext, group: Group, name: string, behaviour: Probe) {
  indicators(this, group).push(healthIndicator(name, probeFor(behaviour) as never));
});

Given('a readiness memory indicator limited to {int} bytes', function (this: ScenarioContext, limit: number) {
  indicators(this, 'readiness').push(new MemoryHealthIndicator(limit));
});

Given('a readiness TCP indicator {string} for a listening local port', async function (this: ScenarioContext, name: string) {
  indicators(this, 'readiness').push(new TcpHealthIndicator(name, 'localhost', (await listening(this)).port));
});

Given('a readiness TCP indicator {string} for a closed local port', async function (this: ScenarioContext, name: string) {
  const listener = await listening(this);
  await listener.close();
  indicators(this, 'readiness').push(new TcpHealthIndicator(name, 'localhost', listener.port));
});

Given('a Nest application exposing health endpoints', async function (this: ScenarioContext) {
  @Module({
    imports: [
      HealthModule.register({
        liveness: [healthIndicator('process', () => true)],
        readiness: [healthIndicator('database', () => true), healthIndicator('cache', () => false)],
      }),
    ],
  })
  class HealthApp {}
  const moduleRef = await Test.createTestingModule({ imports: [HealthApp] }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  await listen(this, app);
});

Given('a Nest application with the health path {string}, liveness {string} and readiness {string}', async function (this: ScenarioContext, path: string, live: string, ready: string) {
  @Module({
    imports: [HealthModule.register({ path, livenessPath: live, readinessPath: ready, readiness: [healthIndicator('database', () => true)] })],
  })
  class CustomHealthApp {}
  const moduleRef = await Test.createTestingModule({ imports: [CustomHealthApp] }).compile();
  await listen(this, moduleRef.createNestApplication({ logger: false }));
});

When('I run the {word} checks with a timeout of {int} ms and exposed errors {word}', async function (this: ScenarioContext, group: Group, timeoutMs: number, expose: string) {
  const service = new HealthService({
    liveness: indicators(this, 'liveness'),
    readiness: indicators(this, 'readiness'),
    timeoutMs,
    exposeErrors: expose === 'true',
  });
  this.store('health-report', await (group === 'liveness' ? service.liveness() : service.readiness()));
});

When('I request the health path {string}', async function (this: ScenarioContext, path: string) {
  await request(this, path);
});

Then('the health status should be {word}', function (this: ScenarioContext, status: string) {
  assert.equal(report(this).status, status);
});

Then('the check {string} should be {word}', function (this: ScenarioContext, name: string, status: string) {
  assert.equal(report(this).checks[name]?.status, status);
});

Then('the check {string} should report the error {string}', function (this: ScenarioContext, name: string, error: string) {
  assert.equal(report(this).checks[name]?.error, error);
});

Then('the check {string} should have a latency and the detail {string} equal to {int}', function (this: ScenarioContext, name: string, detail: string, value: number) {
  const check = report(this).checks[name];
  assert.ok(check !== undefined && check.latency_ms >= 0);
  assert.equal(check.details?.[detail], value);
});

Then('the check {string} should have the detail {string} equal to {string}', function (this: ScenarioContext, name: string, detail: string, value: string) {
  assert.equal(String(report(this).checks[name]?.details?.[detail]), value);
});

Then('the check {string} should have a failure reason', function (this: ScenarioContext, name: string) {
  const reason = report(this).checks[name]?.details?.['reason'];
  assert.ok(typeof reason === 'string' && reason !== '');
});

Then('the check {string} should have memory details', function (this: ScenarioContext, name: string) {
  const details = report(this).checks[name]?.details;
  assert.ok(typeof details?.['heap_used_bytes'] === 'number' && typeof details['rss_bytes'] === 'number');
});

Then('the health response status should be {int}', function (this: ScenarioContext, status: number) {
  assert.equal(this.require<HttpResult>('http-result').status, status);
});

Then('the health response should list the check {string} as {word}', function (this: ScenarioContext, name: string, status: string) {
  const body = this.require<HttpResult>('http-result').body as { status: string; checks?: Record<string, { status: string }> };
  const checks = body.checks ?? ((body as unknown as { message?: HealthReport }).message?.checks ?? {});
  assert.equal((checks as Record<string, { status: string }>)[name]?.status, status);
});

interface Point {
  attributes: Record<string, unknown>;
  value: unknown;
}

function metrics(world: ScenarioContext): Metrics {
  return world.require<Metrics>('metrics-service');
}

async function points(world: ScenarioContext, name: string): Promise<Point[]> {
  const metric = await memory(world).metric(name);
  assert.ok(metric, `no metric named ${name}`);
  return metric.dataPoints as unknown as Point[];
}

function numeric(value: unknown): number {
  return typeof value === 'number' ? value : Number((value as { sum?: number }).sum);
}

Given('in-memory metrics with the duration buckets {string}', function (this: ScenarioContext, buckets: string) {
  const telemetry = startMemory(this, { METRICS_DURATION_BUCKETS_S: buckets === '' ? [] : buckets.split(',').map(Number) });
  this.store('metrics-service', new Metrics({ config: telemetry.config }));
});

Given('an in-memory function decorated with {word} named {string} that {word}', function (this: ScenarioContext, decorator: string, name: string, behaviour: string) {
  startMemory(this);
  const kind: DecoratorKind = decorator === 'CountCalls' ? 'count-calls' : 'measure-duration';
  const mapped: Behaviour = behaviour === 'returns' ? 'returns' : behaviour === 'fails' ? 'throws-runtime' : 'throws-not-found';
  this.store('function-under-test', { call: decorate(kind, { name }, 'sync', mapped), spanName: '', metricName: name, kind });
});

When('I add {int} to the counter {string} with attribute {string} set to {string}', function (this: ScenarioContext, amount: number, name: string, key: string, value: string) {
  metrics(this).counter(name).add(amount, { [key]: value });
});

When('I increment the up-down counter {string} twice and decrement it once', function (this: ScenarioContext, name: string) {
  const counter = metrics(this).upDownCounter(name);
  counter.increment();
  counter.increment({ side: 'a' });
  counter.decrement();
});

When('I set the gauge {string} to {int} and then to {int}', function (this: ScenarioContext, name: string, first: number, second: number) {
  const gauge = metrics(this).gauge(name);
  gauge.set(first);
  gauge.set(second);
});

When('I record {float} in the histogram {string} with unit {string}', function (this: ScenarioContext, value: number, name: string, unit: string) {
  metrics(this).histogram(name, { unit }).record(value);
});

When('I record {float} in the histogram {string} with buckets {string}', function (this: ScenarioContext, value: number, name: string, buckets: string) {
  metrics(this).histogram(name, { unit: 's', buckets: buckets.split(',').map(Number) }).record(value);
});

When('I time the histogram {string} with a stop that adds the attribute {string}', function (this: ScenarioContext, name: string, key: string) {
  const stop = metrics(this).histogram(name, { unit: 's' }).startTimer({ stage: 'run' });
  this.store('timer-seconds', stop({ [key]: 'done' }));
});

When('I measure a successful and a failing job with the histogram {string}', async function (this: ScenarioContext, name: string) {
  const histogram = metrics(this).histogram(name, { unit: 's' });
  await histogram.measure(() => 'fine');
  this.store('error', await captureError(() => histogram.measure(() => Promise.reject(new TypeError('job failed')))));
});

When('I observe the gauge {string} as the number {int}', function (this: ScenarioContext, name: string, value: number) {
  metrics(this).observableGauge(name, () => value);
});

When('I observe the gauge {string} for the queues {string} and {string}', function (this: ScenarioContext, name: string, first: string, second: string) {
  metrics(this).observableGauge(name, () => [
    { value: 1, attributes: { queue: first } },
    { value: 2, attributes: { queue: second } },
  ]);
});

When('I create the counter {string} twice', function (this: ScenarioContext, name: string) {
  this.store('same-instrument', metrics(this).counter(name) === metrics(this).counter(name));
});

When('I call the in-memory instrumented function {int} time(s)', async function (this: ScenarioContext, times: number) {
  const target = this.require<{ call: (arguments_?: Record<string, unknown>) => unknown }>('function-under-test');
  for (let index = 0; index < times; index += 1) await captureError(() => target.call({ userId: 1 }));
});

When('I restart in-memory telemetry', async function (this: ScenarioContext) {
  await memory(this).stop();
  memory(this).start();
});

Then('the metric {string} should have the single value {int}', async function (this: ScenarioContext, name: string, expected: number) {
  const found = await points(this, name);
  assert.equal(found.length, 1);
  assert.equal(numeric(found[0]?.value), expected);
});

Then('the metric {string} should have the value {int} for attribute {string} equal to {string}', async function (this: ScenarioContext, name: string, expected: number, key: string, value: string) {
  const found = await points(this, name);
  assert.equal(numeric(found.find((point) => point.attributes[key] === value)?.value), expected);
});

Then('the metric {string} should sum to {int}', async function (this: ScenarioContext, name: string, expected: number) {
  const found = await points(this, name);
  assert.equal(found.reduce((total, point) => total + numeric(point.value), 0), expected);
});

Then('the histogram {string} should use the bucket boundaries {string}', async function (this: ScenarioContext, name: string, boundaries: string) {
  const [point] = await points(this, name);
  const value = point?.value as { buckets: { boundaries: number[] } } | undefined;
  assert.deepEqual(value?.buckets.boundaries, boundaries.split(',').map(Number));
});

Then('the histogram {string} should use the SDK default bucket boundaries', async function (this: ScenarioContext, name: string) {
  const [point] = await points(this, name);
  const value = point?.value as { buckets: { boundaries: number[] } } | undefined;
  assert.ok(value?.buckets.boundaries.includes(250));
});

Then('the histogram {string} should hold {int} datapoint(s) with count {int}', async function (this: ScenarioContext, name: string, series: number, count: number) {
  const found = await points(this, name);
  assert.equal(found.length, series);
  assert.equal(found.reduce((total, point) => total + (point.value as { count: number }).count, 0), count);
});

Then('the histogram {string} should have a datapoint with {string} equal to {string}', async function (this: ScenarioContext, name: string, key: string, value: string) {
  const found = await points(this, name);
  assert.ok(found.some((point) => point.attributes[key] === value));
});

Then('the timer should have returned a non-negative number of seconds', function (this: ScenarioContext) {
  assert.ok(this.require<number>('timer-seconds') >= 0);
});

Then('both counter lookups should return the same instrument', function (this: ScenarioContext) {
  assert.equal(this.require<boolean>('same-instrument'), true);
});

Then('the metric {string} should have a datapoint with {string} equal to {string}', async function (this: ScenarioContext, name: string, key: string, value: string) {
  assert.ok((await points(this, name)).some((point) => point.attributes[key] === value));
});

Then('the metric {string} should have no datapoint with the attribute {string}', async function (this: ScenarioContext, name: string, key: string) {
  assert.ok((await points(this, name)).every((point) => point.attributes[key] === undefined));
});

function httpResult(world: ScenarioContext): HttpResult {
  return world.require<HttpResult>('http-result');
}

function lineNamed(world: ScenarioContext, message: string): Record<string, unknown> {
  const line = world.require<Capture>('log-capture').lines().find((entry) => entry['message'] === message);
  assert.ok(line, `no log line "${message}"`);
  return line;
}

Given('a Nest application with the observability module', async function (this: ScenarioContext) {
  await startOrdersApp(this);
});

Given('a Nest application with the observability module and the tracing interceptor disabled', async function (this: ScenarioContext) {
  await startOrdersApp(this, { tracingInterceptor: false } as OrdersAppOptions);
});

Given('a Nest application with the observability module and the HTTP metrics interceptor disabled', async function (this: ScenarioContext) {
  await startOrdersApp(this, { httpMetricsInterceptor: false } as OrdersAppOptions);
});

Given('a Nest application with the observability module and the metrics prefix {string}', async function (this: ScenarioContext, prefix: string) {
  await startOrdersApp(this, { httpMetricsPrefix: prefix });
});

Given('a Nest application with the observability module and the request id header {string}', async function (this: ScenarioContext, header: string) {
  await startOrdersApp(this, { requestIdHeader: header });
});

Given('an enabled OpenTelemetry configuration whose SDK was not started', function (this: ScenarioContext) {
  this.store('otel-section', Object.assign(new OtelConfigSection(), { IS_ENABLED: true, TRACES_ENABLED: false, METRICS_ENABLED: false, LOGS_ENABLED: false, INSTRUMENTATIONS: [], RESOURCE_DETECTORS: [] }));
});

When('I request the order path {string}', async function (this: ScenarioContext, path: string) {
  await request(this, path);
});

When('I request the order path {string} with the header {string} set to {string}', async function (this: ScenarioContext, path: string, header: string, value: string) {
  await request(this, path, { [header]: value });
});

When('I create the observability module with startSdk {word}', async function (this: ScenarioContext, startSdk: string) {
  const config = this.require<OtelConfigSection>('otel-section');
  const moduleRef = await Test.createTestingModule({
    imports: [ObservabilityModule.forRoot({ config, startSdk: startSdk === 'true' ? undefined : false })],
  }).compile();
  await moduleRef.init();
  this.onCleanup(() => moduleRef.close());
  this.store('module-ref', moduleRef);
  this.store('service', moduleRef.get(ObservabilityService));
  this.store('indicator', moduleRef.get(ObservabilityHealthIndicator));
});

When('I create the observability module on top of running in-memory telemetry', async function (this: ScenarioContext) {
  const telemetry = startMemory(this);
  const moduleRef = await Test.createTestingModule({ imports: [ObservabilityModule.forRoot({ config: telemetry.config })] }).compile();
  await moduleRef.init();
  this.onCleanup(() => moduleRef.close());
  this.store('service', moduleRef.get(ObservabilityService));
  this.store('indicator', moduleRef.get(ObservabilityHealthIndicator));
});

When('I close the observability module', async function (this: ScenarioContext) {
  await this.require<{ close(): Promise<void> }>('module-ref').close();
});

Then('the order response status should be {int}', function (this: ScenarioContext, status: number) {
  assert.equal(httpResult(this).status, status);
});

Then('the response header {string} should be a generated UUID', function (this: ScenarioContext, header: string) {
  assert.match(httpResult(this).headers.get(header) ?? '', /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
});

Then('the response header {string} should be {string}', function (this: ScenarioContext, header: string, expected: string) {
  assert.equal(httpResult(this).headers.get(header), expected);
});

Then('the order body should expose the request id from the header {string}', function (this: ScenarioContext, header: string) {
  const body = httpResult(this).body as { requestId: string };
  assert.equal(body.requestId, httpResult(this).headers.get(header));
});

Then('the log line {string} should carry request id {string}, actor {string} and a redacted password', function (this: ScenarioContext, message: string, requestId: string, actor: string) {
  const line = lineNamed(this, message);
  assert.equal(line['request_id'], requestId);
  assert.equal(line['actor_id'], actor);
  assert.equal(line['password'], '***');
});

Then('the error body should have code {string}', function (this: ScenarioContext, code: string) {
  assert.equal((httpResult(this).body as { code: string }).code, code);
});

Then('the handler span {string} should carry the Nest attributes for {string}', function (this: ScenarioContext, name: string, handler: string) {
  const span = memory(this).spanNamed(name);
  assert.ok(span, `no span ${name}`);
  assert.equal(span.attributes['nest.controller'], 'OrdersController');
  assert.equal(span.attributes['nest.handler'], handler);
  assert.equal(span.attributes['nest.context_type'], 'http');
});

Then('the handler span {string} should have status {word}', function (this: ScenarioContext, name: string, status: string) {
  const code = memory(this).spanNamed(name)?.status.code;
  assert.equal(code === 2 ? 'ERROR' : 'UNSET', status);
});

Then('no handler span {string} should be recorded', function (this: ScenarioContext, name: string) {
  assert.equal(memory(this).spanNamed(name), undefined);
});

Then('the HTTP duration metric {string} should have a datapoint for route {string} with status {int}', async function (this: ScenarioContext, name: string, route: string, status: number) {
  const metric = await memory(this).metric(name);
  assert.ok(metric, `no metric ${name}`);
  const points = metric.dataPoints as unknown as Array<{ attributes: Record<string, unknown> }>;
  assert.ok(points.some((point) => point.attributes['http.route'] === route && point.attributes['http.response.status_code'] === status && point.attributes['http.request.method'] === 'GET'));
});

Then('the HTTP duration metric {string} should have a datapoint with error type {string}', async function (this: ScenarioContext, name: string, type: string) {
  const metric = await memory(this).metric(name);
  const points = (metric?.dataPoints ?? []) as unknown as Array<{ attributes: Record<string, unknown> }>;
  assert.ok(points.some((point) => point.attributes['error.type'] === type));
});

Then('the active request counter {string} should be back at zero', async function (this: ScenarioContext, name: string) {
  const metric = await memory(this).metric(name);
  const points = (metric?.dataPoints ?? []) as unknown as Array<{ value: number }>;
  assert.equal(points.reduce((total, point) => total + point.value, 0), 0);
});

Then('no metric named {string} should be recorded', async function (this: ScenarioContext, name: string) {
  assert.equal(await memory(this).metric(name), undefined);
});

Then('the observability status should be enabled but not started and the indicator down', function (this: ScenarioContext) {
  const status = this.require<ObservabilityService>('service').status();
  assert.equal(status.enabled, true);
  assert.equal(status.started, false);
  assert.equal(this.require<ObservabilityHealthIndicator>('indicator').check().status, 'down');
});

Then('the observability status should be started with service {string} and the indicator up', function (this: ScenarioContext, service: string) {
  const status: ObservabilityStatus = this.require<ObservabilityService>('service').status();
  assert.equal(status.started, true);
  assert.equal(status.service.name, service);
  assert.deepEqual(status.exporters, {});
  const check = this.require<ObservabilityHealthIndicator>('indicator').check();
  assert.equal(check.status, 'up');
});

Then('the module should have started the SDK on its own', function (this: ScenarioContext) {
  assert.equal(isObservabilityStarted(), true);
  assert.equal(this.require<ObservabilityService>('service').status().started, true);
});

Then('the SDK should not be running', function (this: ScenarioContext) {
  assert.equal(isObservabilityStarted(), false);
});

Then('flushing through the service should resolve', async function (this: ScenarioContext) {
  await this.require<ObservabilityService>('service').flush();
});

function result<T>(world: ScenarioContext): T {
  return world.require<T>('redaction-result');
}

When('I redact the following JSON document', function (this: ScenarioContext, document: string) {
  this.store('redaction-result', redactSensitive(JSON.parse(document) as unknown));
});

When('I redact an object that references itself', function (this: ScenarioContext) {
  const value: Record<string, unknown> = { name: 'loop', password: 'p' };
  value['self'] = value;
  this.store('redaction-result', redactSensitive(value));
});

When('I redact a structure nested {int} levels deep with a maximum depth of {int}', function (this: ScenarioContext, levels: number, depth: number) {
  let value: Record<string, unknown> = { leaf: true };
  for (let level = 0; level < levels; level += 1) value = { next: value };
  this.store('redaction-result', redactSensitive(value, { maxDepth: depth }));
});

When('I redact an Error with cause {string} and a token property {string}', function (this: ScenarioContext, cause: string, token: string) {
  const error = Object.assign(new Error('outer failure', { cause: new Error(cause) }), { token });
  this.store('redaction-result', redactSensitive(error));
});

When('I redact an object holding a Date and a class instance', function (this: ScenarioContext) {
  const moment = new Date(0);
  const instance = new (class Handle { secret = 'hidden'; })();
  this.store('redaction-input', { moment, instance });
  this.store('redaction-result', redactSensitive({ moment, instance }));
});

When('I redact the headers authorization {string}, cookie {string} and accept {string}', function (this: ScenarioContext, authorization: string, cookie: string, accept: string) {
  this.store('redaction-result', redactHeaders({ authorization, cookie, accept }));
});

When('I redact the URL {string}', function (this: ScenarioContext, url: string) {
  this.store('redaction-result', redactUrl(url));
});

When('I redact the URL {string} with the fields {string} and censor {string}', function (this: ScenarioContext, url: string, fields: string, censor: string) {
  this.store('redaction-result', redactUrl(url, { fields: fields.split(','), censor }));
});

When('I check whether the key {string} is sensitive', function (this: ScenarioContext, key: string) {
  this.store('redaction-result', isSensitiveKey(key));
});

Then('the redacted document should equal', function (this: ScenarioContext, expected: string) {
  assert.deepEqual(result(this), JSON.parse(expected));
});

Then('the redacted value should mark the cycle as {string}', function (this: ScenarioContext, marker: string) {
  assert.equal(result<Record<string, unknown>>(this)['self'], marker);
  assert.equal(result<Record<string, unknown>>(this)['password'], '***');
});

Then('the redacted value should contain {string} where the depth ran out', function (this: ScenarioContext, marker: string) {
  assert.ok(JSON.stringify(result(this)).includes(marker));
});

Then('the redacted error should keep its type, message and cause and censor the token', function (this: ScenarioContext) {
  const copy = result<Record<string, unknown>>(this);
  assert.equal(copy['type'], 'Error');
  assert.equal(copy['message'], 'outer failure');
  assert.equal((copy['cause'] as Record<string, unknown>)['message'], 'inner');
  assert.equal(copy['token'], '***');
});

Then('the Date should be returned unchanged and the class instance should be redacted', function (this: ScenarioContext) {
  const input = this.require<Record<string, unknown>>('redaction-input');
  const output = result<Record<string, unknown>>(this);
  assert.equal(output['moment'], input['moment']);
  assert.deepEqual(output['instance'], { secret: '***' });
});

Then('the redacted headers should be authorization {string}, cookie {string} and accept {string}', function (this: ScenarioContext, authorization: string, cookie: string, accept: string) {
  assert.deepEqual(result(this), { authorization, cookie, accept });
});

Then('the redacted URL should be {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(result(this), expected);
});

Then('the key sensitivity should be {word}', function (this: ScenarioContext, expected: string) {
  assert.equal(result(this), expected === 'true');
});

function section(world: ScenarioContext): OtelConfigSection {
  if (!world.has('otel-section')) world.store('otel-section', new OtelConfigSection());
  return world.require<OtelConfigSection>('otel-section');
}

function parsePairs(text: string, separator: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const pair of text.split(separator).filter((item) => item.includes('='))) {
    const index = pair.indexOf('=');
    env[pair.slice(0, index)] = pair.slice(index + 1);
  }
  return env;
}

function show(value: unknown): string {
  if (Array.isArray(value)) return value.join(',');
  if (typeof value !== 'object' || value === null) return String(value);
  return Object.entries(value).map((pair) => pair.join('=')).join(',');
}

Given('an OpenTelemetry section with {word} {string}', function (this: ScenarioContext, field: string, value: string) {
  const target = section(this) as unknown as Record<string, unknown>;
  if (Array.isArray(target[field])) target[field] = value.split(',');
  else target[field] = typeof target[field] === 'object' ? parsePairs(value, ',') : value;
});

Given('an OTLP configuration with protocol {string} and endpoint {string}', function (this: ScenarioContext, protocol: string, endpoint: string) {
  Object.assign(section(this), { PROTOCOL: protocol as OtlpProtocol, OTLP_ENDPOINT: endpoint });
});

Given('the APM server {string} with secret token {string} and API key {string}', function (this: ScenarioContext, url: string, secret: string, key: string) {
  Object.assign(section(this), { APM_SERVER_URL: url, APM_SECRET_TOKEN: secret, APM_API_KEY: key });
});

Given('the Sentry DSN {string} and the traces endpoint {string}', function (this: ScenarioContext, dsn: string, endpoint: string) {
  Object.assign(section(this), { SENTRY_DSN: dsn, TRACES_ENDPOINT: endpoint });
});

When('I resolve the {word} target', function (this: ScenarioContext, signal: Signal) {
  this.store('target', resolveOtlpTarget(section(this), signal));
});

When('I apply the standard environment variable {string} with the value {string}', function (this: ScenarioContext, name: string, value: string) {
  applyStandardEnv(Object.assign(section(this), { USE_STANDARD_ENV: true }), { [name]: value });
});

When('I load the observability config from {string}', async function (this: ScenarioContext, pairs: string) {
  this.store('loaded-config', await loadObservabilityConfig({ env: parsePairs(pairs, ';') }));
});

When('I start OpenTelemetry in memory', function (this: ScenarioContext) {
  startMemory(this);
  this.store('handle', getObservability());
});

When('I start a disabled OpenTelemetry configuration', function (this: ScenarioContext) {
  this.store('handle', startObservability(new OtelConfigSection()));
});

When('I start OpenTelemetry with instrumentations {string} and no exporters', function (this: ScenarioContext, names: string) {
  const config = Object.assign(new OtelConfigSection(), { IS_ENABLED: true, INSTRUMENTATIONS: names.split(','), RESOURCE_DETECTORS: [] });
  this.onCleanup(shutdownObservability);
  this.store('handle', startObservability(config, { spanProcessors: [], metricReaders: [], logRecordProcessors: [] }));
});

When('I flush and shut down OpenTelemetry while nothing is running', async function (this: ScenarioContext) {
  this.store('error', await captureError(async () => {
    await flushObservability();
    await shutdownObservability();
  }));
});

When('I build the resource for the service {string}', function (this: ScenarioContext, name: string) {
  const config = section(this);
  config.SERVICE_NAME = name;
  config.RESOURCE_DETECTORS = [];
  this.store('resource', createResource(config));
});

When('I resolve the service without a name', function (this: ScenarioContext) {
  this.store('resolved', resolveService(section(this)));
});

When('I parse the Sentry DSN {string}', async function (this: ScenarioContext, dsn: string) {
  this.store('error', await captureError(() => this.store('dsn-parts', parseSentryDsn(dsn))));
});

Then('the handle should be started with the service name {string}', function (this: ScenarioContext, name: string) {
  const handle = this.require<ObservabilityHandle>('handle');
  assert.equal(handle.started, true);
  assert.equal(handle.resource?.attributes['service.name'], name);
  assert.equal(handle.logsExportEnabled, true);
  assert.deepEqual(handle.targets, {});
});

Then('starting OpenTelemetry a second time should return the same handle', function (this: ScenarioContext) {
  assert.equal(startObservability(memory(this).config), this.require<ObservabilityHandle>('handle'));
});

Then('the handle should report that it is not started', function (this: ScenarioContext) {
  const handle = this.require<ObservabilityHandle>('handle');
  assert.equal(handle.started, false);
  assert.equal(isObservabilityStarted(), false);
  assert.equal(handle.logsExportEnabled, false);
});

Then('the disabled handle should flush and shut down without effect', async function (this: ScenarioContext) {
  const handle = this.require<ObservabilityHandle>('handle');
  await handle.forceFlush();
  await handle.shutdown();
});

Then('the instrumentation report should list {string} as enabled or unavailable and {string} as enabled', function (this: ScenarioContext, optional: string, enabled: string) {
  const report = this.require<ObservabilityHandle>('handle').instrumentations;
  assert.ok(report.enabled.includes(enabled));
  assert.ok([...report.enabled, ...report.unavailable].includes(optional));
});

Then('the instrumentation report should be empty', function (this: ScenarioContext) {
  assert.deepEqual(this.require<ObservabilityHandle>('handle').instrumentations, { enabled: [], unavailable: [] });
});

Then('the target should have url {string}, source {string} and authorization {string}', function (this: ScenarioContext, url: string, source: string, authorization: string) {
  const target = this.get<OtlpTarget | undefined>('target');
  assert.equal(target?.url ?? 'none', url);
  assert.equal(target?.source ?? 'none', source);
  assert.equal(target?.headers['Authorization'] ?? target?.headers['x-sentry-auth'] ?? 'none', authorization);
});

Then('the target protocol should be {string}', function (this: ScenarioContext, protocol: string) {
  assert.equal(this.get<OtlpTarget>('target')?.protocol, protocol);
});

Then('the section field {string} should be {string}', function (this: ScenarioContext, field: string, expected: string) {
  assert.equal(show((section(this) as unknown as Record<string, unknown>)[field]), expected);
});

Then('the loaded config field {string} should be {string}', function (this: ScenarioContext, path: string, expected: string) {
  const value = path.split('.').reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], this.require('loaded-config'));
  assert.equal(show(value), expected);
});

Then('the resource should include {string} equal to {string}', function (this: ScenarioContext, key: string, expected: string) {
  assert.equal(this.require<ReturnType<typeof createResource>>('resource').attributes[key], expected);
});

Then('the resource should not include {string}', function (this: ScenarioContext, key: string) {
  assert.equal(this.require<ReturnType<typeof createResource>>('resource').attributes[key], undefined);
});

Then('the resolved service should be {string}, version {string} and environment {string}', function (this: ScenarioContext, name: string, version: string, environment: string) {
  const resolved = this.require<ReturnType<typeof resolveService>>('resolved');
  assert.equal(resolved.name, name);
  assert.equal(resolved.version ?? 'none', version);
  assert.equal(resolved.environment ?? 'none', environment);
});

Then('the DSN parts should be key {string}, host {string}, project {string} and origin {string}', function (this: ScenarioContext, key: string, host: string, project: string, origin: string) {
  assert.deepEqual(this.require('dsn-parts'), { publicKey: key, host, projectId: project, origin });
});

Then('the Sentry OTLP URL for {string} of {string} should be {string} with the auth header {string}', function (this: ScenarioContext, signal: Signal, dsn: string, url: string, header: string) {
  assert.equal(sentryOtlpUrl(dsn, signal), url);
  assert.equal(sentryAuthHeader(dsn)['x-sentry-auth'], header);
});

const FAILURES: Record<string, () => unknown> = {
  NotFoundError: () => new NotFoundError(),
  InternalError: () => new InternalError(),
  Error: () => new Error('plain'),
  'HttpException 404': () => new HttpException('missing', 404),
  'HttpException 502': () => new HttpException('upstream', 502),
  string: () => 'just text',
};

function define(
  world: ScenarioContext,
  kind: DecoratorKind,
  flavour: Flavour,
  behaviour: Behaviour,
  options: Record<string, unknown>,
  parameter: 'userId' | 'password' | 'payload' = 'userId',
): void {
  world.store('function-under-test', {
    call: decorate(kind, options, flavour, behaviour, parameter),
    spanName: (options['name'] as string | undefined) ?? 'Holder.work',
    metricName: (options['name'] as string | undefined) ?? '',
    kind,
  });
}

function target(world: ScenarioContext): { call: (arguments_?: Record<string, unknown>) => unknown } {
  return world.require('function-under-test');
}

function spanOf(world: ScenarioContext, name: string) {
  const span = memory(world).spanNamed(name);
  assert.ok(span, `no span named ${name}`);
  return span;
}

Given('TraceSpan in-memory function {string} capturing {string} at index {int}', function (this: ScenarioContext, name: string, parameter: string, index: number) {
  startMemory(this);
  define(this, 'traced', 'sync', 'returns', { name, captureArgs: [index] }, parameter as 'userId');
});

Given('TraceSpan in-memory function {string} capturing the payload', function (this: ScenarioContext, name: string) {
  startMemory(this);
  define(this, 'traced', 'sync', 'returns', { name, captureArgs: ['payload'] }, 'payload');
});

Given('TraceSpan in-memory function {string} with kind CLIENT and static attribute {string} set to {string}', function (this: ScenarioContext, name: string, key: string, value: string) {
  startMemory(this);
  define(this, 'traced', 'sync', 'returns', { name, kind: 2, attributes: { [key]: value } });
});

Given('an async function decorated with TraceSpan that raises an error', function (this: ScenarioContext) {
  startMemory(this);
  define(this, 'traced', 'async', 'throws-runtime', {});
});

Given('an in-memory sync function decorated with TraceRoot named {string}', function (this: ScenarioContext, name: string) {
  startMemory(this);
  define(this, 'traced-root', 'sync', 'returns', { name });
});

When('I call the in-memory function with the payload {string}', async function (this: ScenarioContext, payload: string) {
  this.store('error', await captureError(() => target(this).call({ payload })));
});

When('I call the in-memory function with a payload of {int} characters', async function (this: ScenarioContext, length: number) {
  this.store('error', await captureError(() => target(this).call({ payload: 'x'.repeat(length) })));
});

When('I call the in-memory function with an object payload holding {int} characters', async function (this: ScenarioContext, length: number) {
  this.store('error', await captureError(() => target(this).call({ payload: { text: 'x'.repeat(length) } })));
});

When('I call the in-memory function with the object payload {string}', async function (this: ScenarioContext, key: string) {
  this.store('error', await captureError(() => target(this).call({ payload: { [key]: 1 } })));
});

When('I call the in-memory function with userId {int}', async function (this: ScenarioContext, userId: number) {
  this.store('error', await captureError(() => target(this).call({ userId })));
});

When('I call the in-memory function with an undefined payload', async function (this: ScenarioContext) {
  this.store('error', await captureError(() => target(this).call({})));
});

When('I call the in-memory function inside the ambient span {string}', async function (this: ScenarioContext, name: string) {
  const span = trace.getTracer('bdd').startSpan(name);
  this.store('ambient-span', span);
  this.store('error', await captureError(() => context.with(trace.setSpan(context.active(), span), () => target(this).call({ userId: 1 }))));
  span.end();
});

When('I record the failure {string} on a span', function (this: ScenarioContext, kind: string) {
  startMemory(this);
  const failure = (FAILURES[kind] as () => unknown)();
  const span = trace.getTracer('bdd').startSpan('failure_span');
  recordSpanError(span, failure);
  span.end();
  this.store('classified', { type: errorType(failure), handled: isHandledClientError(failure) });
});

Then('the in-memory span {string} should have attribute {string} equal to {string}', function (this: ScenarioContext, name: string, key: string, expected: string) {
  assert.equal(String(spanOf(this, name).attributes[key]), expected);
});

Then('the in-memory span {string} should have attribute {string} ending with {string}', function (this: ScenarioContext, name: string, key: string, suffix: string) {
  const value = spanOf(this, name).attributes[key];
  assert.ok(typeof value === 'string' && value.endsWith(suffix));
});

Then('the in-memory span {string} attribute {string} should be {int} characters long', function (this: ScenarioContext, name: string, key: string, length: number) {
  assert.equal(String(spanOf(this, name).attributes[key]).length, length);
});

Then('the in-memory span {string} should have kind {int}', function (this: ScenarioContext, name: string, kind: number) {
  assert.equal(spanOf(this, name).kind, kind);
});

Then('the in-memory span {string} should link to the ambient span and start a new trace', function (this: ScenarioContext, name: string) {
  const ambient = this.require<Span>('ambient-span').spanContext();
  const span = spanOf(this, name);
  assert.notEqual(span.spanContext().traceId, ambient.traceId);
  assert.equal(span.links[0]?.context.spanId, ambient.spanId);
});

Then('the in-memory span {string} should have status {word}', function (this: ScenarioContext, name: string, status: string) {
  const code = spanOf(this, name).status.code;
  assert.equal(code === 2 ? 'ERROR' : code === 1 ? 'OK' : 'UNSET', status);
});

Then('the in-memory span {string} should have {int} exception event(s)', function (this: ScenarioContext, name: string, count: number) {
  assert.equal(spanOf(this, name).events.filter((event) => event.name === 'exception').length, count);
});

Then('the in-memory span {string} should have error type {string}', function (this: ScenarioContext, name: string, type: string) {
  assert.equal(spanOf(this, name).attributes['error.type'], type);
});

Then('the failure should be classified as error type {string} and handled {word}', function (this: ScenarioContext, type: string, handled: string) {
  const classified = this.require<{ type: string; handled: boolean }>('classified');
  assert.equal(classified.type, type);
  assert.equal(classified.handled, handled === 'true');
});

Then('the failure span should have status {word}', function (this: ScenarioContext, status: string) {
  const code = spanOf(this, 'failure_span').status.code;
  assert.equal(code === 2 ? 'ERROR' : 'UNSET', status);
});

Given('OpenTelemetry is running in memory', function (this: ScenarioContext) {
  startMemory(this);
});

Given('OpenTelemetry is running in memory with system metrics', function (this: ScenarioContext) {
  startMemory(this, { SYSTEM_METRICS_ENABLED: true });
});

When('I call a plain function wrapped with traceSpan as {string}', function (this: ScenarioContext, name: string) {
  traceSpan(() => undefined, { name })();
});

When('I call a plain function wrapped with countCalls {string} and measureDuration {string}', function (this: ScenarioContext, calls: string, duration: string) {
  measureDuration(countCalls(() => undefined, { name: calls }), { name: duration })();
});

When('a plain function wrapped with countCalls {string} is aborted', async function (this: ScenarioContext, name: string) {
  const aborted = countCalls(() => Promise.reject(new DOMException('stopped', 'AbortError')), { name });
  await assert.rejects(aborted);
});

When(
  'a plain function wrapped with traceSpan {string} and measureDuration {string} is aborted',
  async function (this: ScenarioContext, span: string, duration: string) {
    const stopped = (): Promise<never> => Promise.reject(new DOMException('stopped', 'AbortError'));
    await assert.rejects(traceSpan(measureDuration(stopped, { name: duration }), { name: span }));
  },
);

When('I call a plain function wrapped with measureDuration whose histogram fails to record', function (this: ScenarioContext) {
  const broken = (): never => {
    throw new Error('instrument down');
  };
  const instrument = { add: broken, record: broken };
  const meter = { createCounter: () => instrument, createHistogram: () => instrument };
  metricsApi.disable();
  metricsApi.setGlobalMeterProvider({ getMeter: () => meter } as unknown as MeterProvider);
  this.onCleanup(() => metricsApi.disable());
  this.store('measured-result', measureDuration(() => 'kept', { name: 'bdd.broken.duration' })());
});

Then('the measured function should still return its result', function (this: ScenarioContext) {
  assert.equal(this.require<string>('measured-result'), 'kept');
});

Given('OpenTelemetry is running in memory with a metric cardinality limit of {int}', function (this: ScenarioContext, limit: number) {
  startMemory(this, { METRICS_CARDINALITY_LIMIT: limit });
});

When('I record {int} distinct attribute sets on a counter', function (this: ScenarioContext, count: number) {
  const counter = metricsApi.getMeter('bdd').createCounter('bdd.cardinality');
  for (let index = 0; index < count; index += 1) counter.add(1, { tenant: `tenant-${index}` });
});

Then('the counter should hold {int} series and {int} overflow series', async function (this: ScenarioContext, series: number, overflow: number) {
  const found = await points(this, 'bdd.cardinality');
  assert.equal(found.length, series);
  assert.equal(found.filter((point) => point.attributes['otel.metric.overflow'] === true).length, overflow);
});

When('I call a plain function wrapped with measureDuration {string} in milliseconds', function (this: ScenarioContext, name: string) {
  measureDuration(() => undefined, { name, unit: 'ms' })();
});

When('I call a static, a kept and an excluded method of a class decorated with TraceClass', function (this: ScenarioContext) {
  class Report {
    static build(): Report {
      return new Report();
    }

    render(): string {
      return 'report';
    }

    format(): string {
      return 'skipped';
    }
  }
  TraceClass({ exclude: ['format'] })(Report);
  const report = Report.build();
  report.render();
  report.format();
});

When('I start OpenTelemetry with an endpoint that cannot be used', function (this: ScenarioContext) {
  const config = Object.assign(new OtelConfigSection(), {
    IS_ENABLED: true,
    OTLP_ENDPOINT: 'not a url',
    PROTOCOL: OtlpProtocol.HttpJson,
    INSTRUMENTATIONS: [],
    RESOURCE_DETECTORS: [],
  });
  this.onCleanup(shutdownObservability);
  this.store('handle', startObservability(config));
});

Then('the span {string} should be exported once', function (this: ScenarioContext, name: string) {
  assert.equal(memory(this).spans.filter((span) => span.name === name).length, 1);
});

Then('the metric {string} should have a point with status {string}', async function (this: ScenarioContext, name: string, status: string) {
  const found = await points(this, name);
  assert.ok(found.some((point) => point.attributes['status'] === status), `no ${status} point in ${name}`);
});

Then('the metric {string} should have the unit {string}', async function (this: ScenarioContext, name: string, unit: string) {
  assert.equal((await memory(this).metric(name))?.descriptor.unit, unit);
});

Then('the metric {string} should be collected', async function (this: ScenarioContext, name: string) {
  assert.ok(await memory(this).metric(name), `no metric named ${name}`);
});

Then('the exported span names should be {string}', function (this: ScenarioContext, names: string) {
  assert.deepEqual(memory(this).spans.map((span) => span.name).sort(), names.split(', '));
});
