import { LogLevel } from './logging.section.js';

export enum OtlpProtocol {
  Grpc = 'grpc',
  HttpProtobuf = 'http/protobuf',
  HttpJson = 'http/json',
}

export enum OtlpCompression {
  None = 'none',
  Gzip = 'gzip',
}

export enum TracesSampler {
  AlwaysOn = 'always_on',
  AlwaysOff = 'always_off',
  TraceIdRatio = 'traceidratio',
  ParentBasedAlwaysOn = 'parentbased_always_on',
  ParentBasedAlwaysOff = 'parentbased_always_off',
  ParentBasedTraceIdRatio = 'parentbased_traceidratio',
}

export enum MetricsExporter {
  Otlp = 'otlp',
  Pull = 'pull',
  Pushgateway = 'pushgateway',
}

export enum LogsExporter {
  Console = 'console',
  Otlp = 'otlp',
}

export const PROPAGATOR_NAMES = ['tracecontext', 'baggage', 'b3', 'b3multi', 'none'] as const;
export const INSTRUMENTATION_NAMES = ['http', 'grpc', 'nestjs', 'pg', 'mysql2', 'ioredis', 'redis', 'undici', 'aws-sdk', 'cassandra-driver', 'kafka', 'typeorm', 'prisma'] as const;
export const RESOURCE_DETECTOR_NAMES = ['service_instance', 'host', 'os', 'process', 'env'] as const;

export const DEFAULT_REDACT_FIELDS: readonly string[] = [
  'password',
  'passwd',
  'secret',
  'token',
  'authorization',
  'api_key',
  'apikey',
  'cookie',
  'credential',
  'private_key',
];

function isHttpUrl(value: string): boolean {
  try {
    const protocol = new URL(value).protocol;
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

function isPair(value: string): boolean {
  const index = value.indexOf('=');
  return index > 0;
}

function isRegex(value: string): boolean {
  try {
    new RegExp(value);
    return true;
  } catch {
    return false;
  }
}

export class OtelConfigSection {
  IS_ENABLED = false;

  SERVICE_NAME = '';
  SERVICE_VERSION = '';
  ENVIRONMENT = '';
  SERVICE_INSTANCE_ID = '';
  RESOURCE_ATTRIBUTES: string[] = [];
  RESOURCE_DETECTORS: string[] = ['service_instance', 'host', 'os'];

  OTLP_ENDPOINT = 'http://localhost:4317';
  TRACES_ENDPOINT = '';
  METRICS_ENDPOINT = '';
  LOGS_ENDPOINT = '';
  PROTOCOL: OtlpProtocol = OtlpProtocol.Grpc;
  OTLP_HEADERS: string[] = [];
  OTLP_COMPRESSION: OtlpCompression = OtlpCompression.None;
  OTLP_TIMEOUT_MS = 10000;

  TRACES_ENABLED = true;
  METRICS_ENABLED = true;
  LOGS_ENABLED = true;

  TRACES_SAMPLER: TracesSampler = TracesSampler.ParentBasedTraceIdRatio;
  TRACES_SAMPLE_RATIO = 0.1;
  PROPAGATORS: string[] = ['tracecontext', 'baggage'];

  METRICS_EXPORTER: MetricsExporter = MetricsExporter.Otlp;
  METRIC_EXPORT_INTERVAL_MS = 60000;
  METRICS_PULL_HOST = '0.0.0.0';
  METRICS_PULL_PORT = 8200;
  METRICS_DURATION_BUCKETS_S: string[] = ['0.005', '0.01', '0.025', '0.05', '0.1', '0.25', '0.5', '1', '2.5', '5', '10'];

  PUSHGATEWAY_URL = '';
  PUSHGATEWAY_JOB = '';
  PUSHGATEWAY_INTERVAL_MS = 60000;
  PUSHGATEWAY_TIMEOUT_MS = 10000;
  PUSHGATEWAY_GROUPING_KEY: string[] = [];
  PUSHGATEWAY_DELETE_ON_SHUTDOWN = true;

  LOGS_EXPORTER: LogsExporter = LogsExporter.Console;
  LOGS_LEVEL: LogLevel = LogLevel.Info;

  INSTRUMENTATIONS: string[] = INSTRUMENTATION_NAMES.filter((name) => name !== 'nestjs');
  EXCLUDED_URLS: string[] = ['/health'];

  APM_SERVER_URL = '';
  APM_SECRET_TOKEN = '';
  APM_API_KEY = '';
  SENTRY_DSN = '';

  REDACT_FIELDS: string[] = [...DEFAULT_REDACT_FIELDS];
  REDACT_CENSOR = '***';

  USE_STANDARD_ENV = false;

  validate(): string[] {
    const issues: string[] = [];
    const oneOf = (name: string, value: string, allowed: readonly string[]): void => {
      if (!allowed.includes(value)) issues.push(`OTEL__${name} must be one of ${allowed.join(', ')}`);
    };
    const allIn = (name: string, values: readonly string[], allowed: readonly string[]): void => {
      for (const value of values) {
        if (!allowed.includes(value)) issues.push(`OTEL__${name} contains "${value}", allowed: ${allowed.join(', ')}`);
      }
    };
    oneOf('PROTOCOL', this.PROTOCOL, Object.values(OtlpProtocol));
    oneOf('OTLP_COMPRESSION', this.OTLP_COMPRESSION, Object.values(OtlpCompression));
    oneOf('TRACES_SAMPLER', this.TRACES_SAMPLER, Object.values(TracesSampler));
    oneOf('METRICS_EXPORTER', this.METRICS_EXPORTER, Object.values(MetricsExporter));
    oneOf('LOGS_EXPORTER', this.LOGS_EXPORTER, Object.values(LogsExporter));
    oneOf('LOGS_LEVEL', this.LOGS_LEVEL, Object.values(LogLevel));
    allIn('PROPAGATORS', this.PROPAGATORS, PROPAGATOR_NAMES);
    allIn('INSTRUMENTATIONS', this.INSTRUMENTATIONS, INSTRUMENTATION_NAMES);
    allIn('RESOURCE_DETECTORS', this.RESOURCE_DETECTORS, RESOURCE_DETECTOR_NAMES);
    if (!(this.TRACES_SAMPLE_RATIO >= 0 && this.TRACES_SAMPLE_RATIO <= 1)) {
      issues.push('OTEL__TRACES_SAMPLE_RATIO must be between 0 and 1');
    }
    if (!Number.isInteger(this.OTLP_TIMEOUT_MS) || this.OTLP_TIMEOUT_MS < 1) {
      issues.push('OTEL__OTLP_TIMEOUT_MS must be a positive integer');
    }
    if (!Number.isInteger(this.METRIC_EXPORT_INTERVAL_MS) || this.METRIC_EXPORT_INTERVAL_MS < 1) {
      issues.push('OTEL__METRIC_EXPORT_INTERVAL_MS must be a positive integer');
    }
    if (!Number.isInteger(this.METRICS_PULL_PORT) || this.METRICS_PULL_PORT < 0 || this.METRICS_PULL_PORT > 65535) {
      issues.push('OTEL__METRICS_PULL_PORT must be an integer between 0 and 65535');
    }
    if (this.METRICS_DURATION_BUCKETS_S.some((bucket) => !Number.isFinite(Number(bucket)) || Number(bucket) < 0)) {
      issues.push('OTEL__METRICS_DURATION_BUCKETS_S must contain non-negative numbers');
    }
    for (const field of ['PUSHGATEWAY_INTERVAL_MS', 'PUSHGATEWAY_TIMEOUT_MS'] as const) {
      if (!Number.isInteger(this[field]) || this[field] < 1) issues.push(`OTEL__${field} must be a positive integer`);
    }
    if (this.METRICS_ENABLED && this.METRICS_EXPORTER === MetricsExporter.Pushgateway && this.PUSHGATEWAY_URL === '') {
      issues.push('OTEL__PUSHGATEWAY_URL is required when OTEL__METRICS_EXPORTER is pushgateway');
    }
    if (this.PUSHGATEWAY_GROUPING_KEY.some((label) => !isPair(label))) {
      issues.push('OTEL__PUSHGATEWAY_GROUPING_KEY entries must look like key=value');
    }
    const urls: Array<[string, string]> = [
      ['PUSHGATEWAY_URL', this.PUSHGATEWAY_URL],
      ['OTLP_ENDPOINT', this.OTLP_ENDPOINT],
      ['TRACES_ENDPOINT', this.TRACES_ENDPOINT],
      ['METRICS_ENDPOINT', this.METRICS_ENDPOINT],
      ['LOGS_ENDPOINT', this.LOGS_ENDPOINT],
      ['APM_SERVER_URL', this.APM_SERVER_URL],
    ];
    for (const [name, value] of urls) {
      if (value !== '' && !isHttpUrl(value)) issues.push(`OTEL__${name} must be an http or https URL`);
    }
    if (this.OTLP_ENDPOINT === '' && this.APM_SERVER_URL === '' && this.SENTRY_DSN === '' && this.IS_ENABLED) {
      issues.push('OTEL__OTLP_ENDPOINT must be set when OTEL__IS_ENABLED is true');
    }
    if (this.OTLP_HEADERS.some((header) => !isPair(header))) {
      issues.push('OTEL__OTLP_HEADERS entries must look like key=value');
    }
    if (this.RESOURCE_ATTRIBUTES.some((attribute) => !isPair(attribute))) {
      issues.push('OTEL__RESOURCE_ATTRIBUTES entries must look like key=value');
    }
    if (this.EXCLUDED_URLS.some((pattern) => !isRegex(pattern))) {
      issues.push('OTEL__EXCLUDED_URLS entries must be valid regular expressions');
    }
    if (this.APM_SECRET_TOKEN !== '' && this.APM_API_KEY !== '') {
      issues.push('OTEL__APM_SECRET_TOKEN and OTEL__APM_API_KEY are mutually exclusive');
    }
    if ((this.APM_SECRET_TOKEN !== '' || this.APM_API_KEY !== '') && this.APM_SERVER_URL === '') {
      issues.push('OTEL__APM_SERVER_URL is required when an APM credential is set');
    }
    if (this.SENTRY_DSN !== '' && !isSentryDsn(this.SENTRY_DSN)) {
      issues.push('OTEL__SENTRY_DSN must look like https://<key>@<host>/<project>');
    }
    return issues;
  }
}

export function isSentryDsn(value: string): boolean {
  try {
    const url = new URL(value);
    const project = url.pathname.split('/').filter((part) => part !== '').pop();
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.username !== '' && project !== undefined;
  } catch {
    return false;
  }
}
