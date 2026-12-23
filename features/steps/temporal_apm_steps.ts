import { Given, Then } from '@cucumber/cucumber';
import { LogsExporter, OtelConfigSection, OtlpProtocol, TracesSampler } from '@archinest/core';
import { shutdownObservability, startObservability } from '@archinest/observability';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-grpc';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace';
import type { ScenarioContext } from '../scenario_context.js';
import { apmTarget, storedServiceMetric } from '../test_apm.js';
import { createAdapter, createManager, temporalConfig } from './temporal_support.js';

function exportToApm(world: ScenarioContext, route: string, metrics: boolean): void {
  const target = apmTarget(world, route);
  const otel = Object.assign(new OtelConfigSection(), {
    IS_ENABLED: true,
    SERVICE_NAME: target.service,
    PROTOCOL: OtlpProtocol.Grpc,
    OTLP_ENDPOINT: target.endpoint,
    TRACES_SAMPLER: TracesSampler.AlwaysOn,
    LOGS_EXPORTER: LogsExporter.Console,
    INSTRUMENTATIONS: [],
    RESOURCE_DETECTORS: [],
    METRICS_ENABLED: metrics,
  });
  const resource = resourceFromAttributes({ 'service.name': target.service });
  const spanProcessor = new BatchSpanProcessor({ exporter: new OTLPTraceExporter({ url: target.endpoint }) });
  startObservability(otel, { resource, spanProcessors: [spanProcessor] });
  world.onCleanup(shutdownObservability);
  const config = Object.assign(temporalConfig(), { ENABLE_METRICS: metrics });
  const options = { otel, tracing: { spanProcessor, resource } };
  createAdapter(world, config, options);
  createManager(world, config, options);
}

Given(/^Temporal traces are exported to Elastic APM Server (directly|through the collector)$/, function (this: ScenarioContext, route: string) {
  exportToApm(this, route, false);
});

Given(
  /^Temporal metrics and traces are exported to Elastic APM Server (directly|through the collector)$/,
  function (this: ScenarioContext, route: string) {
    exportToApm(this, route, true);
  },
);

Then(
  'Elastic APM Server should store the Temporal metric {string} for task queue {string}',
  async function (this: ScenarioContext, name: string, queue: string) {
    await storedServiceMetric(
      'temporal-core-sdk',
      (document) => name in document && (document['labels'] as Record<string, unknown> | undefined)?.['task_queue'] === queue,
      `metric ${name} of task queue ${queue}`,
    );
  },
);
