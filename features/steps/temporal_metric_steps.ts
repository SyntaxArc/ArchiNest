import assert from 'node:assert/strict';
import { MetricsExporter, OtelPushgatewayConfigSection, OtelConfigSection, OtlpProtocol } from '@archinest/core';
import type { TemporalConfigSection } from '@archinest/core';
import { Given, Then, When } from '@cucumber/cucumber';
import type { ScenarioContext } from '../scenario_context.js';
import { attributeValue, collectorEndpoint, metricsOf } from '../shared_telemetry_stack.js';
import { eventually, uniqueName } from '../test_helpers.js';
import { freePort } from '../../test-support/free-port.js';
import { adapterOf, createAdapter, createManager, queueOf, startWorker, temporalConfig } from './temporal_support.js';

const CORE_SERVICE = 'temporal-core-sdk';

function exportMetrics(
  world: ScenarioContext,
  otelUpdates: Partial<OtelConfigSection> = {},
  configUpdates: Partial<TemporalConfigSection> = {},
): void {
  const protocol = otelUpdates.PROTOCOL ?? OtlpProtocol.Grpc;
  const otel = Object.assign(new OtelConfigSection(), {
    IS_ENABLED: true,
    SERVICE_NAME: uniqueName('temporal-features'),
    OTLP_ENDPOINT: collectorEndpoint(protocol),
    METRICS_ENABLED: true,
    ...otelUpdates,
  });
  const config = Object.assign(temporalConfig(), { ENABLE_METRICS: true, ...configUpdates });
  createAdapter(world, config, { otel });
  createManager(world, config, { otel });
}

Given('Temporal metrics and traces are exported to the collector', function (this: ScenarioContext) {
  exportMetrics(this);
});

Given('Temporal metrics and traces are exported to the collector over HTTP\\/protobuf', function (this: ScenarioContext) {
  exportMetrics(this, { PROTOCOL: OtlpProtocol.HttpProtobuf });
});

Given('Temporal traces are exported to the collector while Temporal metrics are disabled', function (this: ScenarioContext) {
  exportMetrics(this, {}, { ENABLE_METRICS: false });
});

Given('Temporal metrics are exported over OTLP while the app exporter is the Pushgateway', function (this: ScenarioContext) {
  exportMetrics(this, { METRICS_EXPORTER: MetricsExporter.Pushgateway, PUSHGATEWAY: Object.assign(new OtelPushgatewayConfigSection(), { URL: 'http://127.0.0.1:9091' }) });
});

Given('Temporal metrics are served on a scrape endpoint', async function (this: ScenarioContext) {
  const port = await freePort();
  this.store('temporal_scrape_url', `http://127.0.0.1:${port}/metrics`);
  exportMetrics(this, { METRICS_EXPORTER: MetricsExporter.Pull, METRICS_PULL_HOST: '127.0.0.1' }, { METRICS_PULL_PORT: port });
});

Given(
  'a worker limited to {int} concurrent activities is started for task queue {string}',
  async function (this: ScenarioContext, limit: number, queue: string) {
    await startWorker(this, queue, { maxConcurrentActivities: limit });
  },
);

When(
  'I execute the failing retry workflow with {int} attempts on task queue {string}',
  async function (this: ScenarioContext, attempts: number, queue: string) {
    const client = await adapterOf(this).getClient();
    await client.workflow.execute('RetryWorkflow', {
      args: [true, attempts],
      taskQueue: queue,
      workflowId: uniqueName('temporal-retry'),
    });
  },
);

function values(metric: string, labels: Record<string, string>): number[] {
  return metricsOf(CORE_SERVICE)
    .filter((candidate) => candidate.name === metric)
    .flatMap((candidate) => candidate.dataPoints)
    .filter((point) => Object.entries(labels).every(([key, value]) => attributeValue(point.attributes, key) === value))
    .map((point) => {
      const raw = point as { asInt?: string | number; asDouble?: number; count?: string | number };
      return Number(raw.asInt ?? raw.asDouble ?? raw.count);
    });
}

async function exposed(metric: string, labels: Record<string, string>, matches: (value: number) => boolean): Promise<void> {
  await eventually(
    () => {
      const latest = values(metric, labels).at(-1);
      return Promise.resolve(latest !== undefined && matches(latest) ? true : undefined);
    },
    { timeoutMs: 30_000, description: `${metric} ${JSON.stringify(labels)}` },
  );
}

Then(
  'the Temporal gauge {string} for task queue {string} and worker type {string} should settle at {int}',
  async function (this: ScenarioContext, metric: string, queue: string, workerType: string, expected: number) {
    await exposed(metric, { task_queue: queue, worker_type: workerType }, (value) => value === expected);
  },
);

Then(
  'the collector should expose Temporal metric {string} for task queue {string} where {word} is {string}',
  async function (this: ScenarioContext, metric: string, queue: string, label: string, value: string) {
    await exposed(metric, { task_queue: queue, [label]: value }, () => true);
  },
);

Then('the collector should expose Temporal metric {string} for the task queue {string}', async function (this: ScenarioContext, metric: string, queue: string) {
  await exposed(metric, { task_queue: queue }, () => true);
});

Then(
  'the Temporal {string} count for task queue {string} and {word} {string} should be at least {int}',
  async function (this: ScenarioContext, metric: string, queue: string, label: string, value: string, minimum: number) {
    await exposed(metric, { task_queue: queue, [label]: value }, (count) => count >= minimum);
  },
);

Then('the collector should not expose any Temporal metric for task queue {string}', async function (this: ScenarioContext, queue: string) {
  await new Promise((resolve) => setTimeout(resolve, 3000));
  const found = metricsOf(CORE_SERVICE).filter((metric) =>
    metric.dataPoints.some((point) => attributeValue(point.attributes, 'task_queue') === queue),
  );
  assert.deepEqual(found.map((metric) => metric.name), []);
});

Then(
  'the Temporal scrape endpoint should expose {string} for task queue {string}',
  async function (this: ScenarioContext, metric: string, queue: string) {
    const url = this.require<string>('temporal_scrape_url');
    await eventually(
      async () => {
        const lines = (await (await fetch(url)).text()).split('\n');
        return lines.some((line) => line.startsWith(`${metric}{`) && line.includes(`task_queue="${queue}"`)) || undefined;
      },
      { timeoutMs: 30_000, description: `${metric} on ${queueOf(this)}` },
    );
  },
);

Then('the Temporal client should carry a tracing interceptor', async function (this: ScenarioContext) {
  const client = await adapterOf(this).getClient();
  const names = (client.options.interceptors?.workflow ?? []) as object[];
  assert.ok(names.some((item) => item.constructor.name === 'OpenTelemetryWorkflowClientInterceptor'));
});
