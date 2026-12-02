import { OtelConfigSection, LogsExporter, OtlpProtocol, TracesSampler } from '@archinest/core';
import { shutdownObservability, startObservability } from '@archinest/observability';
import { ContainerManager } from './test_containers.js';
import type { CollectorSignal } from './test_containers.js';
import { eventually, uniqueName } from './test_helpers.js';
import type { ScenarioContext } from './scenario_context.js';

export interface KeyValueJson {
  key: string;
  value: Record<string, unknown>;
}

export interface SpanJson {
  name: string;
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  kind?: number | string;
  status?: { code?: number | string; message?: string };
  attributes?: KeyValueJson[];
  events?: Array<{ name: string; attributes?: KeyValueJson[] }>;
  links?: Array<{ traceId: string; spanId: string }>;
  resourceAttributes: KeyValueJson[];
}

export interface MetricJson {
  name: string;
  unit?: string;
  dataPoints: Array<{ attributes?: KeyValueJson[]; count?: string | number; bucketCounts?: unknown[]; explicitBounds?: number[] }>;
  resourceAttributes: KeyValueJson[];
}

export interface LogJson {
  body?: Record<string, unknown>;
  severityText?: string;
  severityNumber?: number | string;
  traceId?: string;
  spanId?: string;
  attributes?: KeyValueJson[];
  resourceAttributes: KeyValueJson[];
}

type Json = Record<string, any>;

export function attributeValue(list: readonly KeyValueJson[] | undefined, key: string): string | number | boolean | undefined {
  const found = list?.find((item) => item.key === key);
  if (found === undefined) return undefined;
  const { value } = found;
  if (typeof value['stringValue'] === 'string') return value['stringValue'];
  if (value['intValue'] !== undefined) return Number(value['intValue']);
  if (typeof value['doubleValue'] === 'number') return value['doubleValue'];
  if (typeof value['boolValue'] === 'boolean') return value['boolValue'];
  return undefined;
}

function belongsTo(resource: Json | undefined, service: string): boolean {
  return attributeValue(resource?.['attributes'] as KeyValueJson[] | undefined, 'service.name') === service;
}

export function spansOf(service: string): SpanJson[] {
  const collector = ContainerManager.get('otel-collector');
  const found: SpanJson[] = [];
  for (const line of collector.readSignal('traces') as Json[]) {
    for (const resourceSpans of (line['resourceSpans'] ?? []) as Json[]) {
      if (!belongsTo(resourceSpans['resource'] as Json | undefined, service)) continue;
      const resourceAttributes = (resourceSpans['resource']?.['attributes'] ?? []) as KeyValueJson[];
      for (const scope of (resourceSpans['scopeSpans'] ?? []) as Json[]) {
        for (const span of (scope['spans'] ?? []) as Json[]) found.push({ ...(span as SpanJson), resourceAttributes });
      }
    }
  }
  return found;
}

export function metricsOf(service: string): MetricJson[] {
  const collector = ContainerManager.get('otel-collector');
  const found: MetricJson[] = [];
  for (const line of collector.readSignal('metrics') as Json[]) {
    for (const resourceMetrics of (line['resourceMetrics'] ?? []) as Json[]) {
      if (!belongsTo(resourceMetrics['resource'] as Json | undefined, service)) continue;
      const resourceAttributes = (resourceMetrics['resource']?.['attributes'] ?? []) as KeyValueJson[];
      for (const scope of (resourceMetrics['scopeMetrics'] ?? []) as Json[]) {
        for (const metric of (scope['metrics'] ?? []) as Json[]) {
          const body = (metric['sum'] ?? metric['gauge'] ?? metric['histogram'] ?? metric['exponentialHistogram'] ?? {}) as Json;
          found.push({
            name: metric['name'] as string,
            unit: metric['unit'] as string | undefined,
            dataPoints: (body['dataPoints'] ?? []) as MetricJson['dataPoints'],
            resourceAttributes,
          });
        }
      }
    }
  }
  return found;
}

export function logsOf(service: string): LogJson[] {
  const collector = ContainerManager.get('otel-collector');
  const found: LogJson[] = [];
  for (const line of collector.readSignal('logs') as Json[]) {
    for (const resourceLogs of (line['resourceLogs'] ?? []) as Json[]) {
      if (!belongsTo(resourceLogs['resource'] as Json | undefined, service)) continue;
      const resourceAttributes = (resourceLogs['resource']?.['attributes'] ?? []) as KeyValueJson[];
      for (const scope of (resourceLogs['scopeLogs'] ?? []) as Json[]) {
        for (const record of (scope['logRecords'] ?? []) as Json[]) found.push({ ...(record as LogJson), resourceAttributes });
      }
    }
  }
  return found;
}

export async function waitForSignal<T>(
  signal: CollectorSignal,
  read: () => T[],
  accept: (items: T[]) => boolean,
  timeoutMs = 20_000,
): Promise<T[]> {
  return eventually(() => {
    const items = read();
    return accept(items) ? items : undefined;
  }, { timeoutMs, intervalMs: 250, description: `collector ${signal} output` });
}

export interface CollectorSession {
  service: string;
  config: OtelConfigSection;
}

export function collectorEndpoint(protocol: OtlpProtocol): string {
  const collector = ContainerManager.get('otel-collector');
  return protocol === OtlpProtocol.Grpc ? collector.grpcEndpoint : collector.httpEndpoint;
}

export function collectorConfig(service: string, overrides: Partial<OtelConfigSection> = {}): OtelConfigSection {
  const protocol = overrides.PROTOCOL ?? OtlpProtocol.HttpProtobuf;
  return Object.assign(new OtelConfigSection(), {
    IS_ENABLED: true,
    SERVICE_NAME: service,
    PROTOCOL: protocol,
    OTLP_ENDPOINT: collectorEndpoint(protocol),
    TRACES_SAMPLER: TracesSampler.AlwaysOn,
    LOGS_EXPORTER: LogsExporter.Otlp,
    INSTRUMENTATIONS: [],
    RESOURCE_DETECTORS: [],
    METRIC_EXPORT_INTERVAL_MS: 1000,
    ...overrides,
  });
}

export function startCollectorTelemetry(world: ScenarioContext, overrides: Partial<OtelConfigSection> = {}): CollectorSession {
  const service = overrides.SERVICE_NAME ?? uniqueName('archinest-bdd');
  const config = collectorConfig(service, { ...overrides, SERVICE_NAME: service });
  startObservability(config);
  world.onCleanup(shutdownObservability);
  const session = { service, config };
  world.store('otel-session', session);
  return session;
}

export function session(world: ScenarioContext): CollectorSession {
  return world.require<CollectorSession>('otel-session');
}

export async function exportAndWait(world: ScenarioContext): Promise<void> {
  await shutdownObservability();
  world.store('otel-exported', true);
}
