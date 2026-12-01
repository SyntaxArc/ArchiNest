import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { attributeValue, logsOf, metricsOf, spansOf, waitForSignal } from '../support/otel-collector.js';
import type { SpanJson } from '../support/otel-collector.js';
import { runFixture } from '../support/otel-child.js';
import type { ChildRun } from '../support/otel-child.js';
import { sleep } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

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
  const run = await runFixture('nest', { OTEL__LOGS_EXPORTER: 'otlp' });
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
