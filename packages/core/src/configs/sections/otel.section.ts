import { isRecord } from '../config-tree.js';
import { LogLevel, normalizeLogLevel } from './logging.section.js';
import {
  atLeast,
  defineNormalized,
  defineNumberList,
  defineOptionalBoolean,
  defineOptionalNumber,
  defineOptionalRecord,
  hideFields,
  setTogether,
} from './section-fields.js';
import {
  INSTRUMENTATION_NAMES,
  LogsExporter,
  MetricsExporter,
  OtlpCompression,
  OtlpProtocol,
  PROPAGATOR_NAMES,
  RESOURCE_DETECTOR_NAMES,
  TracesSampler,
} from './otel.enums.js';
import { fillFromStandardEnv } from './otel-standard-env.js';
import type { StandardEnv } from './otel-standard-env.js';

export {
  INSTRUMENTATION_NAMES,
  LogsExporter,
  MetricsExporter,
  OtlpCompression,
  OtlpProtocol,
  PROPAGATOR_NAMES,
  RESOURCE_DETECTOR_NAMES,
  TracesSampler,
} from './otel.enums.js';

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
  'session',
  'csrf',
];

function isHttpUrl(value: string): boolean {
  try {
    const protocol = new URL(value).protocol;
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

function isRegex(value: string): boolean {
  try {
    new RegExp(value);
    return true;
  } catch {
    return false;
  }
}

const DEFAULT_DURATION_BUCKETS_S = [0.005, 0.01, 0.025, 0.05, 0.075, 0.1, 0.25, 0.5, 0.75, 1, 2.5, 5, 7.5, 10];
const MAX_GROUPING_LABELS = 16;

const DEFAULT_BATCH_SIZE = 512;
const SIGNAL_HEADERS = ['TRACES_HEADERS', 'METRICS_HEADERS', 'LOGS_HEADERS'] as const;

const OPTIONAL_LIMITS = [
  'ATTRIBUTE_COUNT_LIMIT',
  'ATTRIBUTE_VALUE_LENGTH_LIMIT',
  'SPAN_ATTRIBUTE_COUNT_LIMIT',
  'SPAN_ATTRIBUTE_VALUE_LENGTH_LIMIT',
  'SPAN_EVENT_COUNT_LIMIT',
  'SPAN_LINK_COUNT_LIMIT',
  'METRICS_CARDINALITY_LIMIT',
] as const;

export class OtelPushgatewayConfigSection {
  URL = '';
  JOB = '';
  INTERVAL_SECONDS = 60;
  TIMEOUT_SECONDS = 10;
  GROUPING_KEY: Record<string, string> = {};
  DELETE_ON_SHUTDOWN = true;

  validate(): string[] {
    const issues = atLeast('OTEL__PUSHGATEWAY', this, { INTERVAL_SECONDS: 1 });
    if (!(this.TIMEOUT_SECONDS > 0)) issues.push('OTEL__PUSHGATEWAY__TIMEOUT_SECONDS must be greater than 0');
    if (this.URL !== '' && !isHttpUrl(this.URL)) issues.push('OTEL__PUSHGATEWAY__URL must be an http or https URL');
    if (Object.keys(this.GROUPING_KEY).length > MAX_GROUPING_LABELS) {
      issues.push(`OTEL__PUSHGATEWAY__GROUPING_KEY must hold at most ${MAX_GROUPING_LABELS} labels`);
    }
    return issues;
  }
}

export class OtelConfigSection {
  IS_ENABLED = false;
  TRACES_ENABLED = true;
  METRICS_ENABLED = true;
  LOGS_ENABLED = true;

  SERVICE_NAME = '';
  SERVICE_VERSION = '';
  SERVICE_INSTANCE_ID = '';
  ENVIRONMENT = '';
  RESOURCE_ATTRIBUTES: Record<string, string> = {};
  RESOURCE_DETECTORS: string[] = ['service_instance', 'host', 'os'];

  OTLP_ENDPOINT = 'http://localhost:4317';
  TRACES_ENDPOINT = '';
  METRICS_ENDPOINT = '';
  LOGS_ENDPOINT = '';
  PROTOCOL: OtlpProtocol = OtlpProtocol.Grpc;
  OTLP_HEADERS: Record<string, string> = {};
  declare TRACES_HEADERS: Record<string, string> | undefined;
  declare METRICS_HEADERS: Record<string, string> | undefined;
  declare LOGS_HEADERS: Record<string, string> | undefined;
  OTLP_CERTIFICATE = '';
  OTLP_CLIENT_CERTIFICATE = '';
  OTLP_CLIENT_KEY = '';
  declare OTLP_INSECURE: boolean | undefined;
  TRACES_CERTIFICATE = '';
  TRACES_CLIENT_CERTIFICATE = '';
  TRACES_CLIENT_KEY = '';
  declare TRACES_INSECURE: boolean | undefined;
  METRICS_CERTIFICATE = '';
  METRICS_CLIENT_CERTIFICATE = '';
  METRICS_CLIENT_KEY = '';
  declare METRICS_INSECURE: boolean | undefined;
  LOGS_CERTIFICATE = '';
  LOGS_CLIENT_CERTIFICATE = '';
  LOGS_CLIENT_KEY = '';
  declare LOGS_INSECURE: boolean | undefined;
  OTLP_COMPRESSION: OtlpCompression = OtlpCompression.None;
  TIMEOUT = 10;

  TRACES_SAMPLER: TracesSampler = TracesSampler.ParentBasedTraceIdRatio;
  TRACES_SAMPLE_RATIO = 0.1;
  PROPAGATORS: string[] = ['tracecontext', 'baggage'];

  SPAN_BATCH_SCHEDULE_DELAY_MS = 5000;
  SPAN_BATCH_EXPORT_TIMEOUT_MS = 30_000;
  SPAN_BATCH_MAX_QUEUE_SIZE = 4096;
  SPAN_BATCH_MAX_EXPORT_BATCH_SIZE = DEFAULT_BATCH_SIZE;
  LOG_BATCH_SCHEDULE_DELAY_MS = 1000;
  LOG_BATCH_EXPORT_TIMEOUT_MS = 30_000;
  LOG_BATCH_MAX_QUEUE_SIZE = 4096;
  LOG_BATCH_MAX_EXPORT_BATCH_SIZE = DEFAULT_BATCH_SIZE;

  declare ATTRIBUTE_COUNT_LIMIT: number | undefined;
  declare ATTRIBUTE_VALUE_LENGTH_LIMIT: number | undefined;
  declare SPAN_ATTRIBUTE_COUNT_LIMIT: number | undefined;
  declare SPAN_ATTRIBUTE_VALUE_LENGTH_LIMIT: number | undefined;
  declare SPAN_EVENT_COUNT_LIMIT: number | undefined;
  declare SPAN_LINK_COUNT_LIMIT: number | undefined;
  declare METRICS_CARDINALITY_LIMIT: number | undefined;

  METRICS_EXPORTER: MetricsExporter = MetricsExporter.Otlp;
  METRIC_EXPORT_INTERVAL_MS = 60_000;
  METRICS_PULL_HOST = '0.0.0.0';
  METRICS_PULL_PORT = 8200;
  METRICS_DURATION_BUCKETS_S: number[] = [...DEFAULT_DURATION_BUCKETS_S];
  SYSTEM_METRICS_ENABLED = true;
  PUSHGATEWAY = new OtelPushgatewayConfigSection();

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

  constructor() {
    for (const field of OPTIONAL_LIMITS) defineOptionalNumber(this, field);
    for (const field of ['OTLP_INSECURE', 'TRACES_INSECURE', 'METRICS_INSECURE', 'LOGS_INSECURE'] as const) defineOptionalBoolean(this, field);
    for (const field of SIGNAL_HEADERS) defineOptionalRecord(this, field, false);
    defineNumberList(this, 'METRICS_DURATION_BUCKETS_S');
    defineNormalized(this, 'LOGS_LEVEL', normalizeLogLevel);
    hideFields(this, ['OTLP_HEADERS', 'APM_SECRET_TOKEN', 'APM_API_KEY', 'SENTRY_DSN']);
  }

  resolve(isAssigned: (field: string) => boolean = () => false, env?: StandardEnv): void {
    const filled = env === undefined ? new Set<string>() : fillFromStandardEnv(this, env, isAssigned);
    for (const kind of ['SPAN', 'LOG'] as const) {
      const batch = `${kind}_BATCH_MAX_EXPORT_BATCH_SIZE` as const;
      const isUntouched = !isAssigned(batch) && !filled.has(batch) && this[batch] === DEFAULT_BATCH_SIZE;
      if (isUntouched) this[batch] = Math.min(this[batch], this[`${kind}_BATCH_MAX_QUEUE_SIZE`]);
    }
  }

  validate(): string[] {
    return [
      ...this.choiceIssues(),
      ...this.numberIssues(),
      ...this.endpointIssues(),
      ...['OTLP', 'TRACES', 'METRICS', 'LOGS'].flatMap((signal) =>
        setTogether('OTEL', this, `${signal}_CLIENT_CERTIFICATE`, `${signal}_CLIENT_KEY`),
      ),
      ...SIGNAL_HEADERS.filter((field) => this[field] !== undefined && !isRecord(this[field])).map(
        (field) => `OTEL__${field} must be a JSON object or a list of key=value pairs`,
      ),
    ];
  }

  private choiceIssues(): string[] {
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
    if (this.EXCLUDED_URLS.some((pattern) => !isRegex(pattern))) {
      issues.push('OTEL__EXCLUDED_URLS entries must be valid regular expressions');
    }
    if (this.IS_ENABLED && !this.TRACES_ENABLED && !this.METRICS_ENABLED && !this.LOGS_ENABLED) {
      issues.push('OTEL__IS_ENABLED is true but traces, metrics and logs are all disabled');
    }
    return issues;
  }

  private numberIssues(): string[] {
    const issues = atLeast('OTEL', this, {
      METRIC_EXPORT_INTERVAL_MS: 1,
      SPAN_BATCH_SCHEDULE_DELAY_MS: 1,
      SPAN_BATCH_EXPORT_TIMEOUT_MS: 1,
      SPAN_BATCH_MAX_QUEUE_SIZE: 1,
      SPAN_BATCH_MAX_EXPORT_BATCH_SIZE: 1,
      LOG_BATCH_SCHEDULE_DELAY_MS: 1,
      LOG_BATCH_EXPORT_TIMEOUT_MS: 1,
      LOG_BATCH_MAX_QUEUE_SIZE: 1,
      LOG_BATCH_MAX_EXPORT_BATCH_SIZE: 1,
      ...Object.fromEntries(OPTIONAL_LIMITS.map((field) => [field, field === 'METRICS_CARDINALITY_LIMIT' ? 1 : 0])),
    });
    if (!(this.TIMEOUT >= 0.1)) issues.push('OTEL__TIMEOUT must be at least 0.1 seconds');
    if (!(this.TRACES_SAMPLE_RATIO >= 0 && this.TRACES_SAMPLE_RATIO <= 1)) {
      issues.push('OTEL__TRACES_SAMPLE_RATIO must be between 0 and 1');
    }
    if (!Number.isInteger(this.METRICS_PULL_PORT) || this.METRICS_PULL_PORT < 0 || this.METRICS_PULL_PORT > 65535) {
      issues.push('OTEL__METRICS_PULL_PORT must be an integer between 0 and 65535');
    }
    for (const kind of ['SPAN', 'LOG'] as const) {
      if (this[`${kind}_BATCH_MAX_EXPORT_BATCH_SIZE`] > this[`${kind}_BATCH_MAX_QUEUE_SIZE`]) {
        issues.push(`OTEL__${kind}_BATCH_MAX_EXPORT_BATCH_SIZE must not exceed OTEL__${kind}_BATCH_MAX_QUEUE_SIZE`);
      }
    }
    const buckets = this.METRICS_DURATION_BUCKETS_S;
    if (buckets.length === 0 || buckets.some((bucket, index) => !(bucket > (buckets[index - 1] ?? 0)))) {
      issues.push('OTEL__METRICS_DURATION_BUCKETS_S must be positive and strictly increasing');
    }
    return issues;
  }

  private endpointIssues(): string[] {
    const issues: string[] = [];
    for (const field of ['OTLP_ENDPOINT', 'TRACES_ENDPOINT', 'METRICS_ENDPOINT', 'LOGS_ENDPOINT', 'APM_SERVER_URL'] as const) {
      if (this[field] !== '' && !isHttpUrl(this[field])) issues.push(`OTEL__${field} must be an http or https URL`);
    }
    if (this.OTLP_ENDPOINT === '' && this.APM_SERVER_URL === '' && this.SENTRY_DSN === '' && this.IS_ENABLED) {
      issues.push('OTEL__OTLP_ENDPOINT must be set when OTEL__IS_ENABLED is true');
    }
    if (this.METRICS_ENABLED && this.METRICS_EXPORTER === MetricsExporter.Pushgateway && this.PUSHGATEWAY.URL === '') {
      issues.push('OTEL__PUSHGATEWAY__URL is required when OTEL__METRICS_EXPORTER is pushgateway');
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
