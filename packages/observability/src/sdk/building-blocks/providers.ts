import { Logger } from '@nestjs/common';
import { context, logs, metrics, propagation, trace } from '@opentelemetry/api';
import type { TextMapPropagator } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { registerInstrumentations } from '@opentelemetry/instrumentation';
import type { Instrumentation } from '@opentelemetry/instrumentation';
import type { Resource } from '@opentelemetry/resources';
import { LoggerProvider } from '@opentelemetry/sdk-logs';
import type { LogRecordProcessor } from '@opentelemetry/sdk-logs';
import { MeterProvider } from '@opentelemetry/sdk-metrics';
import type { IMetricReader, ViewOptions } from '@opentelemetry/sdk-metrics';
import { TracerProvider } from '@opentelemetry/sdk-trace';
import type { Sampler, SpanLimits, SpanProcessor } from '@opentelemetry/sdk-trace';

export interface Closable {
  shutdown(): Promise<void>;
}

export interface ProviderParts {
  resource: Resource;
  sampler: Sampler;
  propagator: TextMapPropagator | null;
  spanLimits: SpanLimits;
  views: ViewOptions[];
  spanProcessors: SpanProcessor[];
  metricReaders: IMetricReader[];
  logRecordProcessors: LogRecordProcessor[];
  instrumentations: Instrumentation[];
  exporters: Closable[];
}

const logger = new Logger('Observability');

export function disableGlobals(): void {
  trace.disable();
  metrics.disable();
  logs.disable();
  propagation.disable();
  context.disable();
}

export function installProviders(parts: ProviderParts): () => Promise<void> {
  const { resource, instrumentations } = parts;
  const providers: Closable[] = [];
  registerInstrumentations({ instrumentations });
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  if (parts.propagator !== null) propagation.setGlobalPropagator(parts.propagator);
  if (parts.metricReaders.length > 0) {
    const meterProvider = new MeterProvider({ resource, views: parts.views, readers: parts.metricReaders });
    metrics.setGlobalMeterProvider(meterProvider);
    for (const instrumentation of instrumentations) instrumentation.setMeterProvider(meterProvider);
    providers.push(meterProvider);
  }
  if (parts.spanProcessors.length > 0) {
    const tracerProvider = new TracerProvider({
      resource,
      sampler: parts.sampler,
      spanLimits: parts.spanLimits,
      spanProcessors: parts.spanProcessors,
    });
    trace.setGlobalTracerProvider(tracerProvider);
    providers.push(tracerProvider);
  }
  if (parts.logRecordProcessors.length > 0) {
    const loggerProvider = new LoggerProvider({ resource, processors: parts.logRecordProcessors });
    logs.setGlobalLoggerProvider(loggerProvider);
    providers.push(loggerProvider);
  }
  return async () => {
    const results = await Promise.allSettled(providers.map((provider) => provider.shutdown()));
    await Promise.allSettled(parts.exporters.map((exporter) => exporter.shutdown()));
    for (const result of results) {
      if (result.status === 'rejected') logger.warn(`OpenTelemetry could not export the last telemetry: ${reason(result.reason)}`);
    }
  };
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
