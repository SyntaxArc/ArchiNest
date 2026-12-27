import { Logger } from '@nestjs/common';
import { diag } from '@opentelemetry/api';
import type { Instrumentation } from '@opentelemetry/instrumentation';
import { PrometheusExporter } from '@opentelemetry/exporter-prometheus';
import { BatchLogRecordProcessor } from '@opentelemetry/sdk-logs';
import type { LogRecordProcessor } from '@opentelemetry/sdk-logs';
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import type { IMetricReader } from '@opentelemetry/sdk-metrics';
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace';
import type { SpanProcessor } from '@opentelemetry/sdk-trace';
import type { Resource } from '@opentelemetry/resources';
import { LogsExporter, MetricsExporter, applyStandardEnv } from '@archinest/core';
import type { OtelConfigSection } from '@archinest/core';
import { PushgatewayMetricReader } from '../metrics/pushgateway.reader.js';
import { registerSystemMetrics } from '../metrics/system-metrics.js';
import { DatabaseSystemSpanProcessor } from './building-blocks/database-system.processor.js';
import { createLogExporter, createMetricExporter, createSpanExporter } from './building-blocks/exporters.js';
import { createInstrumentations } from './building-blocks/instrumentations.js';
import type { InstrumentationReport } from './building-blocks/instrumentations.js';
import { resolveOtlpTarget } from './building-blocks/otlp-targets.js';
import type { OtlpTarget } from './building-blocks/otlp-targets.js';
import { patchPreloadedBuiltins } from './building-blocks/preloaded.js';
import { batchOptions, metricViews, spanLimits } from './building-blocks/limits.js';
import { createPropagator } from './building-blocks/propagators.js';
import { disableGlobals, installProviders } from './building-blocks/providers.js';
import type { Closable } from './building-blocks/providers.js';
import { createResource } from './building-blocks/resource.js';
import { createSampler } from './building-blocks/sampler.js';

export interface StartObservabilityOptions {
  spanProcessors?: SpanProcessor[];
  metricReaders?: IMetricReader[];
  logRecordProcessors?: LogRecordProcessor[];
  instrumentations?: Instrumentation[] | false;
  resource?: Resource;
}

export interface ObservabilityHandle {
  readonly started: boolean;
  readonly config: OtelConfigSection;
  readonly resource: Resource | undefined;
  readonly targets: Readonly<Targets>;
  readonly instrumentations: InstrumentationReport;
  readonly logsExportEnabled: boolean;
  forceFlush(): Promise<void>;
  shutdown(): Promise<void>;
}

interface Running extends ObservabilityHandle {
  readonly flushables: Array<{ forceFlush(): Promise<void> }>;
}

const RETRY_DELAY_MS = 30_000;

const logger = new Logger('Observability');

let current: Running | undefined;
let retry: NodeJS.Timeout | undefined;

const NOT_STARTED = (config: OtelConfigSection): ObservabilityHandle => ({
  started: false,
  config,
  resource: undefined,
  targets: {},
  instrumentations: { enabled: [], unavailable: [] },
  logsExportEnabled: false,
  forceFlush: async () => {},
  shutdown: async () => {},
});

export function getObservability(): ObservabilityHandle | undefined {
  return current;
}

export function isObservabilityStarted(): boolean {
  return current !== undefined;
}

type Targets = Partial<Record<'traces' | 'metrics' | 'logs', OtlpTarget>>;

function kept<T extends Closable>(exporters: Closable[], exporter: T): T {
  exporters.push(exporter);
  return exporter;
}

function buildSpanProcessors(config: OtelConfigSection, targets: Targets, exporters: Closable[]): SpanProcessor[] {
  if (!config.TRACES_ENABLED) return [];
  const target = resolveOtlpTarget(config, 'traces');
  if (target === undefined) return [];
  targets.traces = target;
  const exporter = kept(exporters, createSpanExporter(target, config));
  return [new BatchSpanProcessor({ exporter, ...batchOptions(config, 'SPAN') })];
}

function buildMetricReaders(config: OtelConfigSection, targets: Targets, exporters: Closable[]): IMetricReader[] {
  if (!config.METRICS_ENABLED) return [];
  if (config.METRICS_EXPORTER === MetricsExporter.Pull) {
    const exporter = new PrometheusExporter({ host: config.METRICS_PULL_HOST, port: config.METRICS_PULL_PORT }, (error) => {
      if (error) diag.warn(`Prometheus scrape endpoint could not start: ${error.message}`);
    });
    return [exporter];
  }
  if (config.METRICS_EXPORTER === MetricsExporter.Pushgateway) return [new PushgatewayMetricReader(config)];
  const target = resolveOtlpTarget(config, 'metrics');
  if (target === undefined) return [];
  targets.metrics = target;
  return [
    new PeriodicExportingMetricReader({
      exporter: kept(exporters, createMetricExporter(target, config)),
      exportIntervalMillis: config.METRIC_EXPORT_INTERVAL_MS,
      exportTimeoutMillis: Math.min(Math.round(config.TIMEOUT * 1000), config.METRIC_EXPORT_INTERVAL_MS),
    }),
  ];
}

function buildLogProcessors(config: OtelConfigSection, targets: Targets, exporters: Closable[]): LogRecordProcessor[] {
  if (!config.LOGS_ENABLED || config.LOGS_EXPORTER !== LogsExporter.Otlp) return [];
  const target = resolveOtlpTarget(config, 'logs');
  if (target === undefined) return [];
  targets.logs = target;
  const exporter = kept(exporters, createLogExporter(target, config));
  return [new BatchLogRecordProcessor({ exporter, ...batchOptions(config, 'LOG') })];
}

export function startObservability(
  config: OtelConfigSection,
  options: StartObservabilityOptions = {},
): ObservabilityHandle {
  if (current !== undefined) return current;
  cancelRetry();
  applyStandardEnv(config);
  if (!config.IS_ENABLED) return NOT_STARTED(config);
  try {
    const targets: Targets = {};
    const exporters: Closable[] = [];
    const exporting = options.spanProcessors ?? buildSpanProcessors(config, targets, exporters);
    const spanProcessors = exporting.length === 0 ? exporting : [new DatabaseSystemSpanProcessor(), ...exporting];
    const metricReaders = options.metricReaders ?? buildMetricReaders(config, targets, exporters);
    const logRecordProcessors = options.logRecordProcessors ?? buildLogProcessors(config, targets, exporters);
    const created =
      options.instrumentations === false
        ? { instrumentations: [], report: { enabled: [], unavailable: [] } }
        : options.instrumentations !== undefined
          ? { instrumentations: options.instrumentations, report: { enabled: options.instrumentations.map((item) => item.instrumentationName), unavailable: [] } }
          : createInstrumentations(config);
    const resource = options.resource ?? createResource(config);
    let shutdownProviders: () => Promise<void>;
    try {
      shutdownProviders = installProviders({
        resource,
        sampler: createSampler(config),
        propagator: createPropagator(config),
        spanLimits: spanLimits(config),
        views: metricViews(config),
        spanProcessors,
        metricReaders,
        logRecordProcessors,
        instrumentations: created.instrumentations,
        exporters,
      });
    } catch (error) {
      disableGlobals();
      throw error;
    }
    if (config.METRICS_ENABLED && config.SYSTEM_METRICS_ENABLED && metricReaders.length > 0) registerSystemMetrics();
    if (created.instrumentations.length > 0) patchPreloadedBuiltins();
    const flushables: Array<{ forceFlush(): Promise<void> }> = [
      ...spanProcessors,
      ...metricReaders,
      ...logRecordProcessors,
    ];
    const handle: Running = {
      started: true,
      config,
      resource,
      targets,
      instrumentations: created.report,
      logsExportEnabled: logRecordProcessors.length > 0,
      flushables,
      forceFlush: async () => {
        await Promise.allSettled(flushables.map((item) => item.forceFlush()));
      },
      shutdown: async () => {
        if (current !== handle) return;
        current = undefined;
        try {
          await shutdownProviders();
        } finally {
          for (const instrumentation of created.instrumentations) instrumentation.disable();
          disableGlobals();
        }
      },
    };
    current = handle;
    return handle;
  } catch (error) {
    retryLater(error, config, options);
    return NOT_STARTED(config);
  }
}

function retryLater(error: unknown, config: OtelConfigSection, options: StartObservabilityOptions): void {
  const reason = error instanceof Error ? error.message : String(error);
  logger.error(
    `OpenTelemetry SDK failed to start, the application runs without telemetry and retries in ${RETRY_DELAY_MS / 1000} seconds: ${reason}`,
    error instanceof Error ? error.stack : undefined,
  );
  retry = setTimeout(() => startObservability(config, options), RETRY_DELAY_MS);
  retry.unref();
}

function cancelRetry(): void {
  clearTimeout(retry);
  retry = undefined;
}

export async function shutdownObservability(): Promise<void> {
  cancelRetry();
  await current?.shutdown();
}

export async function flushObservability(): Promise<void> {
  await current?.forceFlush();
}
