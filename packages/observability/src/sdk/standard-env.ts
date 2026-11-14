import { ObservabilityConfigSection, OtlpCompression, OtlpProtocol, TracesSampler } from '../configs/observability.section.js';

export type StandardEnv = Readonly<Record<string, string | undefined>>;

type Writable = Record<string, unknown>;

function list(raw: string): string[] {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

function isDefault(section: ObservabilityConfigSection, defaults: ObservabilityConfigSection, field: keyof ObservabilityConfigSection): boolean {
  return JSON.stringify(section[field]) === JSON.stringify(defaults[field]);
}

export function applyStandardEnv(
  section: ObservabilityConfigSection,
  env: StandardEnv,
  defaults: ObservabilityConfigSection = new ObservabilityConfigSection(),
): ObservabilityConfigSection {
  const target = section as unknown as Writable;
  const fill = (field: keyof ObservabilityConfigSection, value: unknown): void => {
    if (isDefault(section, defaults, field)) target[field] = value;
  };
  const text = (name: string): string | undefined => {
    const value = env[name]?.trim();
    return value === undefined || value === '' ? undefined : value;
  };
  const oneOf = <T extends string>(value: string | undefined, allowed: readonly T[]): T | undefined =>
    value !== undefined && (allowed as readonly string[]).includes(value) ? (value as T) : undefined;
  const integer = (value: string | undefined): number | undefined => {
    if (value === undefined) return undefined;
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
  };

  const serviceName = text('OTEL_SERVICE_NAME');
  if (serviceName !== undefined) fill('SERVICE_NAME', serviceName);
  const endpoint = text('OTEL_EXPORTER_OTLP_ENDPOINT');
  if (endpoint !== undefined) fill('OTLP_ENDPOINT', endpoint);
  const traces = text('OTEL_EXPORTER_OTLP_TRACES_ENDPOINT');
  if (traces !== undefined) fill('TRACES_ENDPOINT', traces);
  const metrics = text('OTEL_EXPORTER_OTLP_METRICS_ENDPOINT');
  if (metrics !== undefined) fill('METRICS_ENDPOINT', metrics);
  const logs = text('OTEL_EXPORTER_OTLP_LOGS_ENDPOINT');
  if (logs !== undefined) fill('LOGS_ENDPOINT', logs);
  const protocol = oneOf(text('OTEL_EXPORTER_OTLP_PROTOCOL'), Object.values(OtlpProtocol));
  if (protocol !== undefined) fill('PROTOCOL', protocol);
  const headers = text('OTEL_EXPORTER_OTLP_HEADERS');
  if (headers !== undefined) fill('OTLP_HEADERS', list(headers));
  const compression = oneOf(text('OTEL_EXPORTER_OTLP_COMPRESSION'), Object.values(OtlpCompression));
  if (compression !== undefined) fill('OTLP_COMPRESSION', compression);
  const timeout = integer(text('OTEL_EXPORTER_OTLP_TIMEOUT'));
  if (timeout !== undefined) fill('OTLP_TIMEOUT_MS', timeout);
  const sampler = oneOf(text('OTEL_TRACES_SAMPLER'), Object.values(TracesSampler));
  if (sampler !== undefined) fill('TRACES_SAMPLER', sampler);
  const ratio = Number(text('OTEL_TRACES_SAMPLER_ARG'));
  if (text('OTEL_TRACES_SAMPLER_ARG') !== undefined && ratio >= 0 && ratio <= 1) fill('TRACES_SAMPLE_RATIO', ratio);
  const propagators = text('OTEL_PROPAGATORS');
  if (propagators !== undefined) fill('PROPAGATORS', list(propagators));
  const attributes = text('OTEL_RESOURCE_ATTRIBUTES');
  if (attributes !== undefined) fill('RESOURCE_ATTRIBUTES', list(attributes));
  const interval = integer(text('OTEL_METRIC_EXPORT_INTERVAL'));
  if (interval !== undefined) fill('METRIC_EXPORT_INTERVAL_MS', interval);
  if (text('OTEL_SDK_DISABLED')?.toLowerCase() === 'true') section.IS_ENABLED = false;
  return section;
}
