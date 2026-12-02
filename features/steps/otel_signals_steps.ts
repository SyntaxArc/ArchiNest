import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { Given, Then, When } from '@cucumber/cucumber';
import { context, trace } from '@opentelemetry/api';
import { MetricsExporter, OtlpProtocol, TracesSampler } from '@archinest/core';
import {
  Metrics,
  createStructuredLogger,
  flushObservability,
  getObservability,
  isObservabilityStarted,
  shutdownObservability,
  startObservability,
} from '@archinest/observability';
import { attributeValue, collectorEndpoint, logsOf, session, spansOf, waitForSignal, metricsOf } from '../otel_collector.js';
import { decorate } from '../otel_fixtures.js';
import { exportAndSettle, freePort, reconfigure, startAmbient } from '../otel_session.js';
import type { Ambient } from '../otel_session.js';
import { eventually } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';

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
    await reconfigure(this, { SERVICE_VERSION: version, ENVIRONMENT: environment, RESOURCE_ATTRIBUTES: [attribute], SERVICE_INSTANCE_ID: 'bdd-instance' });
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
