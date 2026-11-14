import { InMemoryLogRecordExporter, SimpleLogRecordProcessor } from '@opentelemetry/sdk-logs';
import type { ReadableLogRecord } from '@opentelemetry/sdk-logs';
import { MetricReader } from '@opentelemetry/sdk-metrics';
import type { MetricData, ResourceMetrics } from '@opentelemetry/sdk-metrics';
import { InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace';
import type { ReadableSpan } from '@opentelemetry/sdk-trace';
import { ObservabilityConfigSection, LogsExporter, TracesSampler } from '../configs/observability.section.js';
import { shutdownObservability, startObservability } from '../sdk/start.js';
import type { ObservabilityHandle, StartObservabilityOptions } from '../sdk/start.js';

export class ManualMetricReader extends MetricReader {
  protected override async onForceFlush(): Promise<void> {}

  protected override async onShutdown(): Promise<void> {}
}

export class InMemoryTelemetry {
  readonly spanExporter = new InMemorySpanExporter();
  readonly logExporter = new InMemoryLogRecordExporter();
  metricReader = new ManualMetricReader();
  readonly config: ObservabilityConfigSection;
  private handle: ObservabilityHandle | undefined;

  constructor(overrides: Partial<ObservabilityConfigSection> = {}) {
    this.config = Object.assign(new ObservabilityConfigSection(), {
      IS_ENABLED: true,
      SERVICE_NAME: 'test-service',
      TRACES_SAMPLER: TracesSampler.AlwaysOn,
      LOGS_EXPORTER: LogsExporter.Otlp,
      RESOURCE_DETECTORS: [],
      ...overrides,
    });
  }

  start(options: StartObservabilityOptions = {}): ObservabilityHandle {
    this.metricReader = new ManualMetricReader();
    this.handle = startObservability(this.config, {
      instrumentations: false,
      spanProcessors: [new SimpleSpanProcessor({ exporter: this.spanExporter })],
      metricReaders: [this.metricReader],
      logRecordProcessors: [new SimpleLogRecordProcessor({ exporter: this.logExporter })],
      ...options,
    });
    return this.handle;
  }

  async stop(): Promise<void> {
    await shutdownObservability();
    this.handle = undefined;
  }

  get spans(): ReadableSpan[] {
    return this.spanExporter.getFinishedSpans();
  }

  get logRecords(): ReadableLogRecord[] {
    return this.logExporter.getFinishedLogRecords();
  }

  spanNamed(name: string): ReadableSpan | undefined {
    return this.spans.find((span) => span.name === name);
  }

  async collectMetrics(): Promise<MetricData[]> {
    const { resourceMetrics } = await this.metricReader.collect();
    return flatten(resourceMetrics);
  }

  async metric(name: string): Promise<MetricData | undefined> {
    return (await this.collectMetrics()).find((metric) => metric.descriptor.name === name);
  }

  reset(): void {
    this.spanExporter.reset();
    this.logExporter.reset();
  }
}

function flatten(resourceMetrics: ResourceMetrics): MetricData[] {
  return resourceMetrics.scopeMetrics.flatMap((scope) => scope.metrics);
}

export function startInMemoryTelemetry(
  overrides: Partial<ObservabilityConfigSection> = {},
  options: StartObservabilityOptions = {},
): InMemoryTelemetry {
  const telemetry = new InMemoryTelemetry(overrides);
  telemetry.start(options);
  return telemetry;
}
