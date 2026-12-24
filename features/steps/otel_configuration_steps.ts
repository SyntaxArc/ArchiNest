import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';
import { trace } from '@opentelemetry/api';
import { BaseConfig, ConfigError, DEFAULT_REDACT_FIELDS, OtelConfigSection, isSentryDsn } from '@archinest/core';
import { applyStandardEnv, createResource, loadObservabilityConfig, resolveOtlpTarget, resolveService } from '@archinest/observability';
import type { OtlpTarget, Signal } from '@archinest/observability';
import { startInMemoryTelemetry } from '@archinest/observability/testing';
import { captureError } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';

function config(world: ScenarioContext): OtelConfigSection {
  return world.require<OtelConfigSection>('otel-config');
}

function environment(table: DataTable): Record<string, string> {
  return Object.fromEntries(table.hashes().map((row) => [row['name'] as string, row['value'] as string]));
}

Given('an OpenTelemetry config built from:', function (this: ScenarioContext, source: string) {
  const section = new OtelConfigSection();
  Object.assign(section, JSON.parse(source) as Record<string, unknown>);
  this.store('otel-config', section);
});

Given('the standard OTEL environment:', function (this: ScenarioContext, table: DataTable) {
  this.store('standard-env', environment(table));
});

Given('the OpenTelemetry environment variables:', function (this: ScenarioContext, table: DataTable) {
  this.store('otel-env', environment(table));
});

When('the OpenTelemetry config is validated', function (this: ScenarioContext) {
  this.store('otel-issues', config(this).validate());
});

When('the Sentry DSN {string} is set on the config', function (this: ScenarioContext, dsn: string) {
  config(this).SENTRY_DSN = dsn;
});

When('the standard environment is applied', function (this: ScenarioContext) {
  applyStandardEnv(config(this), this.require<Record<string, string>>('standard-env'));
});

When('the OpenTelemetry configuration is loaded from the environment', async function (this: ScenarioContext) {
  const env = this.require<Record<string, string>>('otel-env');
  const error = await captureError(() => {
    this.store('otel-config', BaseConfig.load({ env }).OTEL);
  });
  this.store('error', error);
  if (error instanceof ConfigError) this.store('config-issues', error.issues);
});

When('the observability configuration is loaded from the environment', async function (this: ScenarioContext) {
  const loaded = await loadObservabilityConfig({ env: this.require<Record<string, string>>('otel-env') });
  this.store('otel-config', loaded.OTEL);
});

Then('the OpenTelemetry config is valid', function (this: ScenarioContext) {
  assert.deepEqual(this.require<string[]>('otel-issues'), []);
});

Then('the OpenTelemetry config is invalid', function (this: ScenarioContext) {
  assert.notDeepEqual(this.require<string[]>('otel-issues'), []);
});

Then('the OpenTelemetry config has the issue {string}', function (this: ScenarioContext, fragment: string) {
  const issues = this.require<string[]>('otel-issues');
  assert.ok(issues.some((issue) => issue.includes(fragment)), `no issue contains "${fragment}": ${issues.join(' | ')}`);
});

Then('the OpenTelemetry configuration issues include {string}', function (this: ScenarioContext, fragment: string) {
  const issues = this.require<string[]>('config-issues');
  assert.ok(issues.some((issue) => issue.includes(fragment)), `no issue contains "${fragment}": ${issues.join(' | ')}`);
});

Then(/^the effective setting "([A-Z_]+)" is (.+)$/, function (this: ScenarioContext, name: string, literal: string) {
  const actual = (config(this) as unknown as Record<string, unknown>)[name];
  assert.deepEqual(actual ?? null, JSON.parse(literal) as unknown);
});

Then('the Sentry DSN {string} is {word} for the DSN check', function (this: ScenarioContext, dsn: string, outcome: string) {
  assert.equal(isSentryDsn(dsn), outcome === 'valid');
});

Then(
  'the default redact fields include {string}, {string}, {string} and {string}',
  function (this: ScenarioContext, first: string, second: string, third: string, fourth: string) {
    for (const name of [first, second, third, fourth]) assert.ok(DEFAULT_REDACT_FIELDS.includes(name), `${name} is not redacted by default`);
    assert.deepEqual(config(this).REDACT_FIELDS, [...DEFAULT_REDACT_FIELDS]);
  },
);

interface ResourceLike {
  attributes: Record<string, unknown>;
  waitForAsyncAttributes?: () => Promise<void>;
}

function attributes(world: ScenarioContext): Record<string, unknown> {
  return world.require<ResourceLike>('otel-resource').attributes;
}

function target(world: ScenarioContext): OtlpTarget {
  const resolved = world.get<OtlpTarget>('otlp-target');
  assert.ok(resolved !== undefined, 'no OTLP target was resolved');
  return resolved;
}

When('the resource is created from the config', async function (this: ScenarioContext) {
  const resource = createResource(config(this)) as unknown as ResourceLike;
  await resource.waitForAsyncAttributes?.();
  this.store('otel-resource', resource);
});

When('the OTLP target of the {word} signal is resolved', async function (this: ScenarioContext, signal: string) {
  let resolved: OtlpTarget | undefined;
  this.store(
    'error',
    await captureError(() => {
      resolved = resolveOtlpTarget(config(this), signal as Signal);
    }),
  );
  this.store('otlp-target', resolved);
});

Then('the resource attribute {string} is {string}', function (this: ScenarioContext, name: string, value: string) {
  assert.equal(attributes(this)[name], value);
});

Then('the resource has the attribute {string}', function (this: ScenarioContext, name: string) {
  assert.ok(name in attributes(this), `the resource has no ${name}`);
});

Then('the resource does not have the attribute {string}', function (this: ScenarioContext, name: string) {
  assert.ok(!(name in attributes(this)), `the resource unexpectedly has ${name}`);
});

Then('the resolved service name is {string}', function (this: ScenarioContext, name: string) {
  assert.equal(resolveService(config(this)).name, name);
});

Then('the OTLP target url is {string}', function (this: ScenarioContext, url: string) {
  assert.equal(target(this).url, url);
});

Then('the OTLP target protocol is {string}', function (this: ScenarioContext, protocol: string) {
  assert.equal(target(this).protocol, protocol);
});

Then('the OTLP target source is {string}', function (this: ScenarioContext, source: string) {
  assert.equal(target(this).source, source);
});

Then('the OTLP target header {string} is {string}', function (this: ScenarioContext, name: string, value: string) {
  assert.equal(target(this).headers[name], value);
});

Then('there is no OTLP target', function (this: ScenarioContext) {
  assert.equal(this.get('otlp-target'), undefined);
});

Then('building an OpenTelemetry config from the following fails with {string}:', function (this: ScenarioContext, fragment: string, source: string) {
  const issues = Object.assign(new OtelConfigSection(), JSON.parse(source) as Partial<OtelConfigSection>).validate();
  assert.ok(issues.some((issue) => issue.includes(fragment)), `no issue contains "${fragment}": ${issues.join(' | ')}`);
});

Then('the {word} signal is sent the headers {}', function (this: ScenarioContext, signal: string, headers: string) {
  assert.deepEqual(resolveOtlpTarget(config(this), signal as Signal)?.headers, JSON.parse(headers) as unknown);
});

When('a span with {int} attributes holding {string} is recorded with the config', async function (this: ScenarioContext, count: number, value: string) {
  const telemetry = startInMemoryTelemetry({
    SPAN_ATTRIBUTE_COUNT_LIMIT: config(this).SPAN_ATTRIBUTE_COUNT_LIMIT,
    SPAN_ATTRIBUTE_VALUE_LENGTH_LIMIT: config(this).SPAN_ATTRIBUTE_VALUE_LENGTH_LIMIT,
  });
  try {
    const attributes = Object.fromEntries(Array.from({ length: count }, (_, index) => [`bdd.attribute.${index}`, value]));
    trace.getTracer('bdd').startSpan('bdd.limited', { attributes }).end();
    this.store('limited-attributes', Object.values(telemetry.spanNamed('bdd.limited')?.attributes ?? {}));
  } finally {
    await telemetry.stop();
  }
});

Then('the recorded span keeps {int} attributes with the value {string}', function (this: ScenarioContext, count: number, value: string) {
  assert.deepEqual(this.require<unknown[]>('limited-attributes'), Array.from({ length: count }, () => value));
});
