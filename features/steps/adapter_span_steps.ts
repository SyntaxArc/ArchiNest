import assert from 'node:assert/strict';
import { startInMemoryTelemetry } from '@archinest/observability/testing';
import type { InMemoryTelemetry } from '@archinest/observability/testing';
import { Given, Then } from '@cucumber/cucumber';
import { UndiciInstrumentation } from '@opentelemetry/instrumentation-undici';
import { SpanStatusCode } from '@opentelemetry/api';
import type { ScenarioContext } from '../scenario_context.js';
import { eventually } from '../test_helpers.js';

function telemetry(world: ScenarioContext): InMemoryTelemetry {
  return world.require<InMemoryTelemetry>('adapter_telemetry');
}

async function spanNamed(world: ScenarioContext, name: string): Promise<InMemoryTelemetry['spans'][number]> {
  return eventually(() => telemetry(world).spans.findLast((span) => span.name === name), { description: `a "${name}" span` });
}

Given('adapter spans are exported to the collector', function (this: ScenarioContext) {
  const started = startInMemoryTelemetry({}, { instrumentations: [new UndiciInstrumentation()] });
  this.store('adapter_telemetry', started);
  this.onCleanup(() => started.stop());
});

Then(
  'the collector should have a span with attribute {string} containing {string}',
  async function (this: ScenarioContext, key: string, value: string) {
    await eventually(
      () => telemetry(this).spans.find((span) => String(span.attributes[key]).includes(value)),
      { description: `a span with ${key} containing ${value}` },
    );
  },
);

Then('the {string} span has attribute {string} equal to {string}', async function (this: ScenarioContext, name: string, key: string, value: string) {
  assert.equal(String((await spanNamed(this, name)).attributes[key]), value);
});

Then('the {string} span ends with error status', async function (this: ScenarioContext, name: string) {
  assert.equal((await spanNamed(this, name)).status.code, SpanStatusCode.ERROR);
});

Then('the {string} span records an exception of type {string}', async function (this: ScenarioContext, name: string, type: string) {
  const types = (await spanNamed(this, name)).events
    .filter((event) => event.name === 'exception')
    .map((event) => String(event.attributes?.['exception.type']));
  assert.ok(types.some((recorded) => recorded.includes(type)), `recorded ${types.join(', ')}`);
});

Then('no exported span exposes {string}', function (this: ScenarioContext, secret: string) {
  const exposed = telemetry(this).spans.filter((span) =>
    JSON.stringify([
      span.name,
      span.status.message,
      span.attributes,
      span.events.map((event) => event.attributes),
    ]).includes(secret),
  );
  assert.deepEqual(exposed.map((span) => span.name), []);
});
