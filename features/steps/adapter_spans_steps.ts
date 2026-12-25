import assert from 'node:assert/strict';
import { Before, Given, Then, When } from '@cucumber/cucumber';
import { attributeValue, spansOf, waitForSignal } from '../shared_telemetry_stack.js';
import type { SpanJson } from '../shared_telemetry_stack.js';
import { ContainerManager } from '../test_containers.js';
import { runAdapterSpans } from '../test_apm.js';
import type { ChildRun } from '../test_helpers_otel.js';
import type { ScenarioContext } from '../scenario_context.js';
import { captureSpansInProcess, expectCapturedSpan } from './adapter_span_steps.js';
import { mysqlConfig, starRocksConfig } from '../test_entity_factory.js';
import { keycloakConfig } from './keycloak_adapter_steps.js';

async function matchingSpan(world: ScenarioContext, matches: (span: SpanJson) => boolean, description: string): Promise<void> {
  const { service } = world.require<ChildRun>('adapter-span-run');
  const spans = await waitForSignal('traces', () => spansOf(service), (items) => items.some(matches)).catch(() => {
    const seen = spansOf(service).map((span) => `${span.name} ${JSON.stringify(span.attributes)}`);
    assert.fail(`no span ${description}; exported: ${seen.join(' | ')}`);
  });
  assert.ok(spans.some(matches));
}

function text(span: SpanJson, ...keys: string[]): string {
  for (const key of keys) {
    const value = attributeValue(span.attributes, key);
    if (value !== undefined) return String(value);
  }
  return '';
}

Before({ tags: '@needs-otel-collector' }, function (this: ScenarioContext) {
  this.store('collector-scenario', true);
});

Given('adapter spans are exported to the collector', function (this: ScenarioContext) {
  if (this.get('collector-scenario') === true) ContainerManager.get('otel-collector');
  else captureSpansInProcess(this);
});

When('I set and get a key through the Redis adapter', async function (this: ScenarioContext) {
  const redis = ContainerManager.get('redis');
  await runAdapterSpans(this, 'redis', { host: redis.host, port: redis.port });
});

When('I search a Redis index through the adapter', async function (this: ScenarioContext) {
  const redis = ContainerManager.get('redis');
  await runAdapterSpans(this, 'redisSearch', { host: redis.host, port: redis.port });
});

When('I run a query through the {word} SQLAlchemy adapter', async function (this: ScenarioContext, database: string) {
  if (database === 'mysql' || database === 'starrocks') {
    const settings = database === 'mysql' ? mysqlConfig() : starRocksConfig();
    await runAdapterSpans(this, database, settings);
    return;
  }
  if (database === 'sqlite') {
    await runAdapterSpans(this, 'sqlite', {});
    return;
  }
  assert.equal(database, 'postgres');
  const url = new URL(await ContainerManager.get('postgres').ensureDatabase('archinest_typeorm'));
  await runAdapterSpans(this, 'postgres', {
    HOST: url.hostname,
    PORT: Number(url.port),
    USERNAME: decodeURIComponent(url.username),
    PASSWORD: decodeURIComponent(url.password),
    DATABASE: url.pathname.slice(1),
  });
});

When('I fetch the discovery document through the Keycloak adapter', async function (this: ScenarioContext) {
  await runAdapterSpans(this, 'keycloak', keycloakConfig());
});

Then(
  'the collector should have a span with attribute {string} containing {string}',
  async function (this: ScenarioContext, key: string, value: string) {
    if (this.get('collector-scenario') === true) {
      await matchingSpan(this, (span) => text(span, key).includes(value), `with ${key} containing ${value}`);
    } else {
      await expectCapturedSpan(this, key, value);
    }
  },
);

Then(
  'the collector should have a database span for {string} containing statement {string}',
  async function (this: ScenarioContext, system: string, statement: string) {
    await matchingSpan(
      this,
      (span) =>
        text(span, 'db.system.name', 'db.system') === system &&
        text(span, 'db.query.text', 'db.statement').toLowerCase().includes(statement.toLowerCase()),
      `for ${system} with statement ${statement}`,
    );
  },
);

Then(
  'the collector should have a span named {string} with attribute {string} containing {string}',
  async function (this: ScenarioContext, name: string, key: string, value: string) {
    await matchingSpan(this, (span) => span.name === name && text(span, key).includes(value), `${name} with ${key} containing ${value}`);
  },
);
