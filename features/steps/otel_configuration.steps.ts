import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';
import { BaseConfig, ConfigError, DEFAULT_REDACT_FIELDS, OtelConfigSection, buildConfig, isSentryDsn } from '@archinest/core';
import { applyStandardEnv, loadObservabilityConfig } from '@archinest/observability';
import { captureError } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

class FeatureConfig extends BaseConfig {}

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
    this.store('otel-config', buildConfig(FeatureConfig, env).OTEL);
  });
  this.store('error', error);
  if (error instanceof ConfigError) this.store('config-issues', error.issues);
});

When('the observability configuration is loaded from the environment', function (this: ScenarioContext) {
  this.store('otel-config', loadObservabilityConfig(this.require<Record<string, string>>('otel-env')).OTEL);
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
  assert.deepEqual(actual, JSON.parse(literal) as unknown);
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
