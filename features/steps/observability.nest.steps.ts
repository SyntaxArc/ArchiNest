import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { Test } from '@nestjs/testing';
import { OtelConfigSection } from '@archinest/core';
import { ObservabilityHealthIndicator, ObservabilityModule, ObservabilityService, isObservabilityStarted } from '@archinest/observability';
import type { ObservabilityStatus } from '@archinest/observability';
import { memory, startMemory } from '../support/otel-memory.js';
import type { Capture } from '../support/otel-memory.js';
import { request } from '../support/otel-nest-app.js';
import type { HttpResult } from '../support/otel-nest-app.js';
import { startOrdersApp } from '../support/otel-orders-app.js';
import type { OrdersAppOptions } from '../support/otel-orders-app.js';
import type { ScenarioContext } from '../support/world.js';

function result(world: ScenarioContext): HttpResult {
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
  assert.equal(result(this).status, status);
});

Then('the response header {string} should be a generated UUID', function (this: ScenarioContext, header: string) {
  assert.match(result(this).headers.get(header) ?? '', /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
});

Then('the response header {string} should be {string}', function (this: ScenarioContext, header: string, expected: string) {
  assert.equal(result(this).headers.get(header), expected);
});

Then('the order body should expose the request id from the header {string}', function (this: ScenarioContext, header: string) {
  const body = result(this).body as { requestId: string };
  assert.equal(body.requestId, result(this).headers.get(header));
});

Then('the log line {string} should carry request id {string}, actor {string} and a redacted password', function (this: ScenarioContext, message: string, requestId: string, actor: string) {
  const line = lineNamed(this, message);
  assert.equal(line['request_id'], requestId);
  assert.equal(line['actor_id'], actor);
  assert.equal(line['password'], '***');
});

Then('the error body should have code {string}', function (this: ScenarioContext, code: string) {
  assert.equal((result(this).body as { code: string }).code, code);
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
