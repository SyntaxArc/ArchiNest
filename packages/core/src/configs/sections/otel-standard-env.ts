import { Logger } from '@nestjs/common';
import { OtlpCompression, OtlpProtocol, PROPAGATOR_NAMES, TracesSampler } from './otel.enums.js';

export type StandardEnv = Readonly<Record<string, string | undefined>>;

export interface StandardEnvSection {
  USE_STANDARD_ENV: boolean;
  IS_ENABLED: boolean;
  validate(): string[];
  resolve(isAssigned?: (field: string) => boolean, env?: StandardEnv): void;
}

type Parse = (raw: string) => unknown;
type Setting = readonly [field: string, variable: string, parse: Parse];

const logger = new Logger('OtelConfig');
const applied = new WeakSet<object>();

const SIGNALS = ['TRACES', 'METRICS', 'LOGS'] as const;
const RATIO_SAMPLERS: readonly string[] = [TracesSampler.TraceIdRatio, TracesSampler.ParentBasedTraceIdRatio];
const MINIMUM_TIMEOUT_MS = 100;

const text: Parse = (raw) => raw;
const lowerCase = (raw: string): string => raw.toLowerCase();

function httpUrl(raw: string): unknown {
  try {
    return ['http:', 'https:'].includes(new URL(raw).protocol) ? raw : undefined;
  } catch {
    return undefined;
  }
}

function flag(raw: string): unknown {
  const value = raw.toLowerCase();
  if (value === 'true') return true;
  return value === 'false' ? false : undefined;
}

function oneOf(allowed: readonly string[], fold: (raw: string) => string = (raw) => raw): Parse {
  return (raw) => (allowed.includes(fold(raw)) ? fold(raw) : undefined);
}

function integer(minimum: number): Parse {
  return (raw) => {
    const value = Number(raw);
    return Number.isInteger(value) && value >= minimum ? value : undefined;
  };
}

function millisecondsAsSeconds(raw: string): unknown {
  const value = Number(raw);
  return Number.isFinite(value) && value >= MINIMUM_TIMEOUT_MS ? value / 1000 : undefined;
}

function ratio(raw: string): unknown {
  const value = Number(raw);
  return value >= 0 && value <= 1 ? value : undefined;
}

function decoded(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function headers(raw: string): unknown {
  const pairs = raw.split(',').map((pair) => pair.trim()).filter((pair) => pair.indexOf('=') > 0);
  if (pairs.length === 0) return undefined;
  return Object.fromEntries(
    pairs.map((pair) => [
      decoded(pair.slice(0, pair.indexOf('=')).trim()).toLowerCase(),
      decoded(pair.slice(pair.indexOf('=') + 1).trim()),
    ]),
  );
}

function propagators(raw: string): unknown {
  const names = raw.split(',').map((name) => name.trim().toLowerCase()).filter((name) => name !== '');
  const isKnown = names.length > 0 && names.every((name) => (PROPAGATOR_NAMES as readonly string[]).includes(name));
  return isKnown ? names : undefined;
}

function tlsSettings(prefix: string, variable: string): Setting[] {
  return [
    [`${prefix}_CERTIFICATE`, `${variable}_CERTIFICATE`, text],
    [`${prefix}_CLIENT_CERTIFICATE`, `${variable}_CLIENT_CERTIFICATE`, text],
    [`${prefix}_CLIENT_KEY`, `${variable}_CLIENT_KEY`, text],
    [`${prefix}_INSECURE`, `${variable}_INSECURE`, flag],
  ];
}

function batchSettings(kind: string, variable: string): Setting[] {
  return [
    [`${kind}_BATCH_SCHEDULE_DELAY_MS`, `${variable}_SCHEDULE_DELAY`, integer(1)],
    [`${kind}_BATCH_EXPORT_TIMEOUT_MS`, `${variable}_EXPORT_TIMEOUT`, integer(1)],
    [`${kind}_BATCH_MAX_QUEUE_SIZE`, `${variable}_MAX_QUEUE_SIZE`, integer(1)],
    [`${kind}_BATCH_MAX_EXPORT_BATCH_SIZE`, `${variable}_MAX_EXPORT_BATCH_SIZE`, integer(1)],
  ];
}

const LIMITS = [
  'ATTRIBUTE_COUNT_LIMIT',
  'ATTRIBUTE_VALUE_LENGTH_LIMIT',
  'SPAN_ATTRIBUTE_COUNT_LIMIT',
  'SPAN_ATTRIBUTE_VALUE_LENGTH_LIMIT',
  'SPAN_EVENT_COUNT_LIMIT',
  'SPAN_LINK_COUNT_LIMIT',
] as const;

const SETTINGS: readonly Setting[] = [
  ['SERVICE_NAME', 'OTEL_SERVICE_NAME', text],
  ['OTLP_ENDPOINT', 'OTEL_EXPORTER_OTLP_ENDPOINT', httpUrl],
  ...SIGNALS.map((signal): Setting => [`${signal}_ENDPOINT`, `OTEL_EXPORTER_OTLP_${signal}_ENDPOINT`, httpUrl]),
  ['PROTOCOL', 'OTEL_EXPORTER_OTLP_PROTOCOL', oneOf(Object.values(OtlpProtocol))],
  ['OTLP_HEADERS', 'OTEL_EXPORTER_OTLP_HEADERS', headers],
  ...SIGNALS.map((signal): Setting => [`${signal}_HEADERS`, `OTEL_EXPORTER_OTLP_${signal}_HEADERS`, headers]),
  ['TIMEOUT', 'OTEL_EXPORTER_OTLP_TIMEOUT', millisecondsAsSeconds],
  ['OTLP_COMPRESSION', 'OTEL_EXPORTER_OTLP_COMPRESSION', oneOf(Object.values(OtlpCompression), lowerCase)],
  ...tlsSettings('OTLP', 'OTEL_EXPORTER_OTLP'),
  ...SIGNALS.flatMap((signal) => tlsSettings(signal, `OTEL_EXPORTER_OTLP_${signal}`)),
  ['PROPAGATORS', 'OTEL_PROPAGATORS', propagators],
  ...batchSettings('SPAN', 'OTEL_BSP'),
  ...batchSettings('LOG', 'OTEL_BLRP'),
  ['METRIC_EXPORT_INTERVAL_MS', 'OTEL_METRIC_EXPORT_INTERVAL', integer(1)],
  ...LIMITS.map((field): Setting => [field, `OTEL_${field}`, integer(0)]),
  ['TRACES_SAMPLER', 'OTEL_TRACES_SAMPLER', oneOf(Object.values(TracesSampler), lowerCase)],
];

function shown(variable: string, raw: string): string {
  return /ENDPOINT|HEADERS/.test(variable) ? variable : `${variable}=${JSON.stringify(raw)}`;
}

export function fillFromStandardEnv(
  section: StandardEnvSection,
  env: StandardEnv,
  isAssigned: (field: string) => boolean,
): ReadonlySet<string> {
  const filled = new Set<string>();
  if (!section.USE_STANDARD_ENV || applied.has(section)) return filled;
  applied.add(section);
  const Section = section.constructor as new () => StandardEnvSection;
  const values = section as unknown as Record<string, unknown>;
  const defaults = new Section() as unknown as Record<string, unknown>;
  const isSet = (field: string): boolean => isAssigned(field) || JSON.stringify(values[field]) !== JSON.stringify(defaults[field]);
  const read = (variable: string): string | undefined => {
    const raw = env[variable]?.trim();
    return raw === undefined || raw === '' ? undefined : raw;
  };
  const updates: Record<string, unknown> = {};
  const accept = ([field, variable, parse]: Setting): void => {
    const raw = read(variable);
    if (raw === undefined || isSet(field)) return;
    const value = parse(raw);
    if (value === undefined) logger.warn(`Ignoring invalid ${shown(variable, raw)}`);
    else updates[field] = value;
  };
  for (const setting of SETTINGS) accept(setting);
  if (RATIO_SAMPLERS.includes(String(updates['TRACES_SAMPLER']))) accept(['TRACES_SAMPLE_RATIO', 'OTEL_TRACES_SAMPLER_ARG', ratio]);

  if (Object.keys(updates).length > 0) {
    const candidate = new Section();
    const copy = candidate as unknown as Record<string, unknown>;
    for (const field of Object.getOwnPropertyNames(section)) copy[field] = values[field];
    Object.assign(copy, updates, { USE_STANDARD_ENV: false });
    candidate.resolve((field) => isSet(field) || field in updates);
    const known = new Set(section.validate());
    if (candidate.validate().some((issue) => !known.has(issue))) {
      logger.warn('Ignoring the standard OTEL_* variables: together they make an invalid configuration');
    } else {
      Object.assign(values, updates);
      for (const field of Object.keys(updates)) filled.add(field);
    }
  }
  if (read('OTEL_SDK_DISABLED')?.toLowerCase() === 'true') section.IS_ENABLED = false;
  return filled;
}

export function applyStandardEnv<T extends StandardEnvSection>(section: T, env: StandardEnv = process.env): T {
  section.resolve(undefined, env);
  return section;
}
