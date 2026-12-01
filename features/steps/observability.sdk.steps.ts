import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { AppConfigSection, OtelConfigSection } from '@archinest/core';
import type { OtlpProtocol } from '@archinest/core';
import {
  applyStandardEnv,
  createResource,
  flushObservability,
  getObservability,
  isObservabilityStarted,
  loadObservabilityConfig,
  parseSentryDsn,
  resolveOtlpTarget,
  resolveService,
  sentryAuthHeader,
  sentryOtlpUrl,
  shutdownObservability,
  startObservability,
} from '@archinest/observability';
import type { ObservabilityHandle, OtlpTarget, Signal } from '@archinest/observability';
import { memory, startMemory } from '../support/otel-memory.js';
import { captureError } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

function section(world: ScenarioContext): OtelConfigSection {
  if (!world.has('otel-section')) world.store('otel-section', new OtelConfigSection());
  return world.require<OtelConfigSection>('otel-section');
}

function parsePairs(text: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const pair of text.split(';').filter((item) => item !== '')) {
    const index = pair.indexOf('=');
    env[pair.slice(0, index)] = pair.slice(index + 1);
  }
  return env;
}

function show(value: unknown): string {
  return Array.isArray(value) ? value.join(',') : String(value);
}

Given('an OpenTelemetry section with {word} {string}', function (this: ScenarioContext, field: string, value: string) {
  const target = section(this) as unknown as Record<string, unknown>;
  target[field] = Array.isArray(target[field]) ? value.split(',') : value;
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
  applyStandardEnv(section(this), { [name]: value });
});

When('I load the observability config from {string}', function (this: ScenarioContext, pairs: string) {
  this.store('loaded-config', loadObservabilityConfig(parsePairs(pairs)));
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
  this.store('resource', createResource(config, this.get<AppConfigSection>('app-section')));
});

When('I resolve the service with the application name {string}', function (this: ScenarioContext, name: string) {
  const app = new AppConfigSection();
  app.NAME = name;
  this.store('resolved', resolveService(section(this), app));
});

When('I resolve the service without an application section', function (this: ScenarioContext) {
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
  const loaded = this.require<Record<string, Record<string, unknown>>>('loaded-config');
  const [group, field] = path.split('.') as [string, string];
  assert.equal(show(loaded[group]?.[field]), expected);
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
