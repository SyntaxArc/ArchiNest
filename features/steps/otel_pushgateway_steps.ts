import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { Given, Then, When } from '@cucumber/cucumber';
import { MetricsExporter, OtelConfigSection, OtelPushgatewayConfigSection } from '@archinest/core';
import {
  getObservability,
  shutdownObservability,
  startObservability,
} from '@archinest/observability';
import { DiagLogLevel, diag } from '@opentelemetry/api';
import { ContainerManager } from '../test_containers.js';
import type { PushgatewayGroup } from '../test_containers.js';
import type { ScenarioContext } from '../scenario_context.js';
import { eventually } from '../test_helpers.js';

const JOB = 'archinest-pushgateway-bdd';

async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function configure(world: ScenarioContext, url: string, deleteOnShutdown = true): Promise<void> {
  await shutdownObservability();
  const config = Object.assign(new OtelConfigSection(), {
    IS_ENABLED: true,
    TRACES_ENABLED: false,
    LOGS_ENABLED: false,
    SERVICE_NAME: JOB,
    METRICS_EXPORTER: MetricsExporter.Pushgateway,
    INSTRUMENTATIONS: [],
    PUSHGATEWAY: Object.assign(new OtelPushgatewayConfigSection(), {
      URL: url,
      INTERVAL_SECONDS: 1,
      TIMEOUT_SECONDS: 1,
      GROUPING_KEY: { instance: 'bdd' },
      DELETE_ON_SHUTDOWN: deleteOnShutdown,
    }),
  });
  world.store('pushgateway-config', config);
  world.onCleanup(shutdownObservability);
}

async function group(job: string): Promise<PushgatewayGroup | undefined> {
  const groups = await ContainerManager.get('pushgateway').groups();
  return groups.find((candidate) => candidate.labels['job'] === job);
}

function pushTime(found: PushgatewayGroup): number {
  return Number((found['push_time_seconds'] as { metrics: { value: string }[] }).metrics[0]?.value);
}

async function realGateway(world: ScenarioContext, deleteOnShutdown: boolean): Promise<void> {
  const container = ContainerManager.get('pushgateway');
  await container.clear();
  await configure(world, container.url, deleteOnShutdown);
}

Given('OpenTelemetry is configured for pushgateway metrics with a real Pushgateway', async function (this: ScenarioContext) {
  await realGateway(this, true);
});

Given(
  'OpenTelemetry is configured for pushgateway metrics with a real Pushgateway that keeps its group on shutdown',
  async function (this: ScenarioContext) {
    await realGateway(this, false);
  },
);

Given('OpenTelemetry is configured for pushgateway metrics with an unreachable Pushgateway', async function (this: ScenarioContext) {
  await configure(this, `http://127.0.0.1:${await closedPort()}`);
});

When('I initialize OpenTelemetry providers from config', function (this: ScenarioContext) {
  const warnings: string[] = [];
  const ignore = (): void => undefined;
  startObservability(this.require<OtelConfigSection>('pushgateway-config'));
  diag.setLogger(
    { error: ignore, warn: (message) => void warnings.push(message), info: ignore, debug: ignore, verbose: ignore },
    { logLevel: DiagLogLevel.WARN, suppressOverrideMessage: true },
  );
  this.onCleanup(() => diag.disable());
  this.store('diag-warnings', warnings);
});

When('I wait for a Pushgateway push', async function () {
  await eventually(() => group(JOB), { description: 'a Pushgateway push' });
});

When('I wait for a Pushgateway push attempt', async function (this: ScenarioContext) {
  const warnings = this.require<string[]>('diag-warnings');
  await eventually(() => warnings.find((message) => message.includes('Failed to push metrics to Pushgateway')), {
    description: 'a failed push',
  });
});

When('I shut down OpenTelemetry providers', async function () {
  await shutdownObservability();
});

When('I note the Pushgateway push time for job {string}', async function (this: ScenarioContext, job: string) {
  const found = await group(job);
  assert.ok(found, `no group for job ${job}`);
  this.store('push-time', pushTime(found));
});

Then('the Pushgateway should have received a push for job {string}', async function (job: string) {
  const found = await group(job);
  assert.equal(found?.last_push_successful, true);
});

Then('the Pushgateway should no longer hold job {string}', async function (job: string) {
  assert.equal(await group(job), undefined);
});

Then('the Pushgateway should still hold job {string}', async function (job: string) {
  assert.ok(await group(job));
});

Then(
  'the Pushgateway push time for job {string} should have advanced',
  async function (this: ScenarioContext, job: string) {
    const found = await group(job);
    assert.ok(found, `no group for job ${job}`);
    assert.ok(pushTime(found) > this.require<number>('push-time'));
  },
);

Then(
  'the Pushgateway group for job {string} should carry label {string} equal to {string}',
  async function (job: string, label: string, value: string) {
    const found = await group(job);
    assert.equal(found?.labels[label], value);
  },
);

Then(
  'the Pushgateway group for job {string} should contain a metric named {string}',
  async function (job: string, needle: string) {
    await eventually(
      async () => {
        const found = await group(job);
        return Object.keys(found ?? {}).find((name) => name.includes(needle));
      },
      { description: `a metric containing ${needle}` },
    );
  },
);

Then('the OpenTelemetry meter provider should be available', function () {
  assert.equal(getObservability()?.started, true);
});
