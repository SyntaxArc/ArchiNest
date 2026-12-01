import assert from 'node:assert/strict';
import { Then } from '@cucumber/cucumber';
import { attributeValue, metricsOf, session, spansOf, waitForSignal } from '../support/otel-collector.js';
import type { MetricJson, SpanJson } from '../support/otel-collector.js';
import { exportAndSettle, functionUnderTest, startAmbient } from '../support/otel-session.js';
import type { Ambient } from '../support/otel-session.js';
import type { ScenarioContext } from '../support/world.js';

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
