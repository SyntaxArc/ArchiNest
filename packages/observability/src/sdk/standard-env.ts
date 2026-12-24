import { OtelConfigSection, OtlpCompression, OtlpProtocol, TracesSampler } from '@archinest/core';
export type StandardEnv = Readonly<Record<string, string | undefined>>;

type Writable = Record<string, unknown>;

const SIGNALS = ['TRACES', 'METRICS', 'LOGS'] as const;
const BATCH_VARIABLES = { SPAN: 'OTEL_BSP', LOG: 'OTEL_BLRP' } as const;
const BATCH_SETTINGS = ['SCHEDULE_DELAY', 'EXPORT_TIMEOUT', 'MAX_QUEUE_SIZE', 'MAX_EXPORT_BATCH_SIZE'] as const;
const LIMIT_FIELDS = [
  'ATTRIBUTE_COUNT_LIMIT',
  'ATTRIBUTE_VALUE_LENGTH_LIMIT',
  'SPAN_ATTRIBUTE_COUNT_LIMIT',
  'SPAN_ATTRIBUTE_VALUE_LENGTH_LIMIT',
  'SPAN_EVENT_COUNT_LIMIT',
  'SPAN_LINK_COUNT_LIMIT',
] as const;

function list(raw: string): string[] {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

function isDefault(section: OtelConfigSection, defaults: OtelConfigSection, field: keyof OtelConfigSection): boolean {
  return JSON.stringify(section[field]) === JSON.stringify(defaults[field]);
}

export function applyStandardEnv(
  section: OtelConfigSection,
  env: StandardEnv,
  defaults: OtelConfigSection = new OtelConfigSection(),
): OtelConfigSection {
  const target = section as unknown as Writable;
  const fill = (field: keyof OtelConfigSection, value: unknown): void => {
    if (isDefault(section, defaults, field)) target[field] = value;
  };
  const text = (name: string): string | undefined => {
    const value = env[name]?.trim();
    return value === undefined || value === '' ? undefined : value;
  };
  const oneOf = <T extends string>(value: string | undefined, allowed: readonly T[]): T | undefined =>
    value !== undefined && (allowed as readonly string[]).includes(value) ? (value as T) : undefined;
  const integer = (value: string | undefined, minimum = 1): number | undefined => {
    if (value === undefined) return undefined;
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed >= minimum ? parsed : undefined;
  };
  const flag = (name: string): boolean | undefined => {
    const value = oneOf(text(name)?.toLowerCase(), ['true', 'false']);
    return value === undefined ? undefined : value === 'true';
  };
  const copy = (field: keyof OtelConfigSection, value: unknown): void => {
    if (value !== undefined) fill(field, value);
  };

  const pairs = (name: string): Record<string, string> | undefined => {
    const value = text(name);
    if (value === undefined) return undefined;
    return Object.fromEntries(
      list(value)
        .filter((pair) => pair.indexOf('=') > 0)
        .map((pair) => [pair.slice(0, pair.indexOf('=')).trim(), pair.slice(pair.indexOf('=') + 1).trim()]),
    );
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
  const headers = pairs('OTEL_EXPORTER_OTLP_HEADERS');
  if (headers !== undefined) fill('OTLP_HEADERS', headers);
  const compression = oneOf(text('OTEL_EXPORTER_OTLP_COMPRESSION'), Object.values(OtlpCompression));
  if (compression !== undefined) fill('OTLP_COMPRESSION', compression);
  const timeout = integer(text('OTEL_EXPORTER_OTLP_TIMEOUT'));
  if (timeout !== undefined) fill('TIMEOUT', timeout / 1000);
  const sampler = oneOf(text('OTEL_TRACES_SAMPLER'), Object.values(TracesSampler));
  if (sampler !== undefined) fill('TRACES_SAMPLER', sampler);
  const ratio = Number(text('OTEL_TRACES_SAMPLER_ARG'));
  if (text('OTEL_TRACES_SAMPLER_ARG') !== undefined && ratio >= 0 && ratio <= 1) fill('TRACES_SAMPLE_RATIO', ratio);
  const propagators = text('OTEL_PROPAGATORS');
  if (propagators !== undefined) fill('PROPAGATORS', list(propagators));
  const attributes = pairs('OTEL_RESOURCE_ATTRIBUTES');
  if (attributes !== undefined) fill('RESOURCE_ATTRIBUTES', attributes);
  const interval = integer(text('OTEL_METRIC_EXPORT_INTERVAL'));
  if (interval !== undefined) fill('METRIC_EXPORT_INTERVAL_MS', interval);
  for (const signal of SIGNALS) copy(`${signal}_HEADERS`, pairs(`OTEL_EXPORTER_OTLP_${signal}_HEADERS`));
  for (const prefix of ['OTLP', ...SIGNALS] as const) {
    const variable = prefix === 'OTLP' ? 'OTEL_EXPORTER_OTLP' : `OTEL_EXPORTER_OTLP_${prefix}`;
    for (const setting of ['CERTIFICATE', 'CLIENT_CERTIFICATE', 'CLIENT_KEY'] as const) {
      copy(`${prefix}_${setting}`, text(`${variable}_${setting}`));
    }
    copy(`${prefix}_INSECURE`, flag(`${variable}_INSECURE`));
  }
  for (const [kind, variable] of Object.entries(BATCH_VARIABLES) as [keyof typeof BATCH_VARIABLES, string][]) {
    for (const setting of BATCH_SETTINGS) {
      const unit = setting === 'SCHEDULE_DELAY' || setting === 'EXPORT_TIMEOUT' ? '_MS' : '';
      copy(`${kind}_BATCH_${setting}${unit}` as keyof OtelConfigSection, integer(text(`${variable}_${setting}`)));
    }
    const batch = `${kind}_BATCH_MAX_EXPORT_BATCH_SIZE` as const;
    if (section[batch] === defaults[batch]) section[batch] = Math.min(section[batch], section[`${kind}_BATCH_MAX_QUEUE_SIZE`]);
  }
  for (const field of LIMIT_FIELDS) copy(field, integer(text(`OTEL_${field}`), 0));
  if (text('OTEL_SDK_DISABLED')?.toLowerCase() === 'true') section.IS_ENABLED = false;
  return section;
}
