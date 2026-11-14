import { context, diag, logs, metrics, propagation, trace } from '@opentelemetry/api';
import type { Instrumentation } from '@opentelemetry/instrumentation';
import { PrometheusExporter } from '@opentelemetry/exporter-prometheus';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { BatchLogRecordProcessor } from '@opentelemetry/sdk-logs';
import type { LogRecordProcessor } from '@opentelemetry/sdk-logs';
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import type { IMetricReader } from '@opentelemetry/sdk-metrics';
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace';
import type { SpanProcessor } from '@opentelemetry/sdk-trace';
import type { Resource } from '@opentelemetry/resources';
import type { AppConfigSection } from '@archinest/core';
import { LogsExporter, MetricsExporter } from '../configs/observability.section.js';
import type { ObservabilityConfigSection } from '../configs/observability.section.js';
import { ObservabilityStartError } from '../errors/observability.errors.js';
import { createLogExporter, createMetricExporter, createSpanExporter } from './exporters.js';
import { createInstrumentations } from './instrumentations.js';
import type { InstrumentationReport } from './instrumentations.js';
import { resolveOtlpTarget } from './otlp-targets.js';
import type { OtlpTarget } from './otlp-targets.js';
import { createPropagator } from './propagators.js';
import { createResource } from './resource.js';
import { createSampler } from './sampler.js';

export interface StartObservabilityOptions {
  app?: AppConfigSection;
  spanProcessors?: SpanProcessor[];
  metricReaders?: IMetricReader[];
  logRecordProcessors?: LogRecordProcessor[];
  instrumentations?: Instrumentation[] | false;
  resource?: Resource;
}

export interface ObservabilityHandle {
  readonly started: boolean;
  readonly config: ObservabilityConfigSection;
  readonly resource: Resource | undefined;
  readonly targets: Readonly<Partial<Record<'traces' | 'metrics' | 'logs', OtlpTarget>>>;
  readonly instrumentations: InstrumentationReport;
  readonly logsExportEnabled: boolean;
  forceFlush(): Promise<void>;
  shutdown(): Promise<void>;
}

interface Running extends ObservabilityHandle {
  readonly flushables: Array<{ forceFlush(): Promise<void> }>;
}

let current: Running | undefined;

const NOT_STARTED = (config: ObservabilityConfigSection): ObservabilityHandle => ({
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

function buildSpanProcessors(
  config: ObservabilityConfigSection,
  targets: Partial<Record<'traces' | 'metrics' | 'logs', OtlpTarget>>,
): SpanProcessor[] {
  if (!config.TRACES_ENABLED) return [];
  const target = resolveOtlpTarget(config, 'traces');
  if (target === undefined) return [];
  targets.traces = target;
  return [new BatchSpanProcessor({ exporter: createSpanExporter(target, config) })];
}

function buildMetricReaders(
  config: ObservabilityConfigSection,
  targets: Partial<Record<'traces' | 'metrics' | 'logs', OtlpTarget>>,
): IMetricReader[] {
  if (!config.METRICS_ENABLED) return [];
  if (config.METRICS_EXPORTER === MetricsExporter.Pull) {
    const exporter = new PrometheusExporter({ host: config.METRICS_PULL_HOST, port: config.METRICS_PULL_PORT }, (error) => {
      if (error) diag.warn(`Prometheus scrape endpoint could not start: ${error.message}`);
    });
    return [exporter];
  }
  const target = resolveOtlpTarget(config, 'metrics');
  if (target === undefined) return [];
  targets.metrics = target;
  return [
    new PeriodicExportingMetricReader({
      exporter: createMetricExporter(target, config),
      exportIntervalMillis: config.METRIC_EXPORT_INTERVAL_MS,
      exportTimeoutMillis: Math.min(config.OTLP_TIMEOUT_MS, config.METRIC_EXPORT_INTERVAL_MS),
    }),
  ];
}

function buildLogProcessors(
  config: ObservabilityConfigSection,
  targets: Partial<Record<'traces' | 'metrics' | 'logs', OtlpTarget>>,
): LogRecordProcessor[] {
  if (!config.LOGS_ENABLED || config.LOGS_EXPORTER !== LogsExporter.Otlp) return [];
  const target = resolveOtlpTarget(config, 'logs');
  if (target === undefined) return [];
  targets.logs = target;
  return [new BatchLogRecordProcessor({ exporter: createLogExporter(target, config) })];
}

function disableGlobals(): void {
  trace.disable();
  metrics.disable();
  logs.disable();
  propagation.disable();
  context.disable();
}

export function startObservability(
  config: ObservabilityConfigSection,
  options: StartObservabilityOptions = {},
): ObservabilityHandle {
  if (current !== undefined) return current;
  if (!config.IS_ENABLED) return NOT_STARTED(config);
  try {
    const targets: Partial<Record<'traces' | 'metrics' | 'logs', OtlpTarget>> = {};
    const spanProcessors = options.spanProcessors ?? buildSpanProcessors(config, targets);
    const metricReaders = options.metricReaders ?? buildMetricReaders(config, targets);
    const logRecordProcessors = options.logRecordProcessors ?? buildLogProcessors(config, targets);
    const created =
      options.instrumentations === false
        ? { instrumentations: [], report: { enabled: [], unavailable: [] } }
        : options.instrumentations !== undefined
          ? { instrumentations: options.instrumentations, report: { enabled: options.instrumentations.map((item) => item.instrumentationName), unavailable: [] } }
          : createInstrumentations(config);
    const resource = options.resource ?? createResource(config, options.app);
    const sdk = new NodeSDK({
      resource,
      autoDetectResources: false,
      sampler: createSampler(config),
      textMapPropagator: createPropagator(config),
      spanProcessors,
      metricReaders,
      logRecordProcessors,
      instrumentations: created.instrumentations,
    });
    sdk.start();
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
          await sdk.shutdown();
        } finally {
          for (const instrumentation of created.instrumentations) instrumentation.disable();
          disableGlobals();
        }
      },
    };
    current = handle;
    return handle;
  } catch (error) {
    throw new ObservabilityStartError({ service: config.SERVICE_NAME }, { cause: error });
  }
}

export async function shutdownObservability(): Promise<void> {
  await current?.shutdown();
}

export async function flushObservability(): Promise<void> {
  await current?.forceFlush();
}
