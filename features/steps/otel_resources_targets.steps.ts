import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { AppConfigSection, OtelConfigSection } from '@archinest/core';
import { createResource, resolveOtlpTarget, resolveService } from '@archinest/observability';
import type { OtlpTarget, Signal } from '@archinest/observability';
import { captureError } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

interface ResourceLike {
  attributes: Record<string, unknown>;
  waitForAsyncAttributes?: () => Promise<void>;
}

function config(world: ScenarioContext): OtelConfigSection {
  return world.require<OtelConfigSection>('otel-config');
}

function attributes(world: ScenarioContext): Record<string, unknown> {
  return world.require<ResourceLike>('otel-resource').attributes;
}

function target(world: ScenarioContext): OtlpTarget {
  const resolved = world.get<OtlpTarget>('otlp-target');
  assert.ok(resolved !== undefined, 'no OTLP target was resolved');
  return resolved;
}

Given(
  'an app section named {string} at version {string} in {string}',
  function (this: ScenarioContext, name: string, version: string, environment: string) {
    const app = new AppConfigSection();
    app.NAME = name;
    app.VERSION = version;
    Object.assign(app, { ENVIRONMENT: environment });
    this.store('otel-app', app);
  },
);

When('the resource is created from the config', async function (this: ScenarioContext) {
  const resource = createResource(config(this), this.get<AppConfigSection>('otel-app')) as unknown as ResourceLike;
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
