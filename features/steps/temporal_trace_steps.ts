import assert from 'node:assert/strict';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { SimpleSpanProcessor, type ReadableSpan } from '@opentelemetry/sdk-trace';
import { Given, Then } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';
import { startInMemoryTelemetry, type InMemoryTelemetry } from '@archinest/observability/testing';
import type { ScenarioContext } from '../scenario_context.js';
import { eventually } from '../test_helpers.js';
import { createAdapter, createManager, temporalConfig } from './temporal_support.js';

Given('Temporal traces are exported to the collector', function (this: ScenarioContext) {
  const telemetry = startInMemoryTelemetry();
  const tracing = {
    spanProcessor: new SimpleSpanProcessor({ exporter: telemetry.spanExporter }),
    resource: resourceFromAttributes({ 'service.name': 'temporal-features' }),
  };
  this.store('temporal_telemetry', telemetry);
  this.onCleanup(() => telemetry.stop());
  createAdapter(this, temporalConfig(), { tracing });
  createManager(this, temporalConfig(), { tracing });
});

const spans = (world: ScenarioContext): ReadableSpan[] => world.require<InMemoryTelemetry>('temporal_telemetry').spans;

async function span(world: ScenarioContext, prefix: string): Promise<ReadableSpan> {
  return eventually(() => Promise.resolve(spans(world).find((candidate) => candidate.name.startsWith(`${prefix}:`))), {
    timeoutMs: 20_000,
    description: `a ${prefix} span`,
  });
}

Then('the collector should have exported Temporal workflow and activity spans:', async function (this: ScenarioContext, table: DataTable) {
  const names = table.hashes().map((row) => row['name']);
  await eventually(
    () => Promise.resolve(names.every((name) => spans(this).some((candidate) => candidate.name === name)) || undefined),
    { timeoutMs: 30_000, description: `spans ${names.join(', ')}` },
  );
  this.store('temporal_span_names', [...(this.get<string[]>('temporal_span_names') ?? []), ...names]);
});

Then('the exported Temporal spans should share one trace id', function (this: ScenarioContext) {
  const names = new Set(this.require<string[]>('temporal_span_names'));
  const traces = new Set(spans(this).filter((candidate) => names.has(candidate.name)).map((candidate) => candidate.spanContext().traceId));
  assert.equal(traces.size, 1);
});

async function assertMessaging(world: ScenarioContext, prefix: string, operation: string, queue: string | undefined): Promise<void> {
  const { attributes } = await span(world, prefix);
  assert.equal(attributes['messaging.system'], 'temporal');
  assert.equal(attributes['messaging.operation.type'], operation);
  assert.equal(attributes['messaging.destination.name'], queue);
}

Then('the exported {word} span should carry messaging attributes for task queue {string}', async function (this: ScenarioContext, prefix: string, queue: string) {
  await assertMessaging(this, prefix, 'process', queue);
});

Then(
  'the exported {word} span should carry messaging {string} attributes for task queue {string}',
  async function (this: ScenarioContext, prefix: string, operation: string, queue: string) {
    await assertMessaging(this, prefix, operation, queue);
  },
);

Then(
  'the exported {word} span should carry messaging {string} attributes without a destination',
  async function (this: ScenarioContext, prefix: string, operation: string) {
    await assertMessaging(this, prefix, operation, undefined);
  },
);
