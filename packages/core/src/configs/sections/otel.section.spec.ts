import { describe, expect, it } from 'vitest';
import { BaseConfig } from '../base.config.js';
import { ConfigError } from '../config-error.js';
import { LogsExporter, MetricsExporter, OtelConfigSection, OtlpProtocol, TracesSampler } from './otel.section.js';

class AppConfig extends BaseConfig {}

const SIGNAL_HEADERS = ['TRACES_HEADERS', 'METRICS_HEADERS', 'LOGS_HEADERS'] as const;

describe('OtelConfigSection', () => {
  it('is disabled by default and mirrors the documented defaults', () => {
    const section = new OtelConfigSection();

    expect(section.IS_ENABLED).toBe(false);
    expect(section.OTLP_ENDPOINT).toBe('http://localhost:4317');
    expect(section.PROTOCOL).toBe(OtlpProtocol.Grpc);
    expect(section.TRACES_SAMPLER).toBe(TracesSampler.ParentBasedTraceIdRatio);
    expect(section.TRACES_SAMPLE_RATIO).toBe(0.1);
    expect(section.METRICS_EXPORTER).toBe(MetricsExporter.Otlp);
    expect(section.LOGS_EXPORTER).toBe(LogsExporter.Console);
    expect(section.PROPAGATORS).toEqual(['tracecontext', 'baggage']);
    expect(section.validate()).toEqual([]);
  });

  it('loads from SECTION__FIELD environment variables as a field of BaseConfig', () => {
    const config = AppConfig.load({ env: {
      OTEL__IS_ENABLED: 'true',
      OTEL__SERVICE_NAME: 'orders',
      OTEL__PROTOCOL: 'http/protobuf',
      OTEL__OTLP_ENDPOINT: 'http://collector:4318',
      OTEL__OTLP_HEADERS: 'x-team=core, x-env=prod',
      OTEL__TRACES_SAMPLE_RATIO: '0.5',
      OTEL__METRICS_ENABLED: 'false',
      OTEL__INSTRUMENTATIONS: 'http,pg',
    } });

    expect(config.OTEL.IS_ENABLED).toBe(true);
    expect(config.OTEL.SERVICE_NAME).toBe('orders');
    expect(config.OTEL.PROTOCOL).toBe(OtlpProtocol.HttpProtobuf);
    expect(config.OTEL.OTLP_HEADERS).toEqual({ 'x-team': 'core', 'x-env': 'prod' });
    expect(config.OTEL.TRACES_SAMPLE_RATIO).toBe(0.5);
    expect(config.OTEL.METRICS_ENABLED).toBe(false);
    expect(config.OTEL.INSTRUMENTATIONS).toEqual(['http', 'pg']);
  });

  it('rejects invalid values at load time with every issue listed', () => {
    const load = (): AppConfig =>
      AppConfig.load({ env: {
        OTEL__PROTOCOL: 'carrier-pigeon',
        OTEL__TRACES_SAMPLE_RATIO: '1.5',
        OTEL__OTLP_ENDPOINT: 'localhost:4317',
        OTEL__PROPAGATORS: 'tracecontext,zipkin',
      } });

    expect(load).toThrow(ConfigError);
    try {
      load();
    } catch (error) {
      const issues = (error as ConfigError).issues;
      expect(issues).toContain('OTEL__PROTOCOL must be one of grpc, http/protobuf, http/json');
      expect(issues).toContain('OTEL__TRACES_SAMPLE_RATIO must be between 0 and 1');
      expect(issues).toContain('OTEL__OTLP_ENDPOINT must be an http or https URL');
      expect(issues.some((issue) => issue.includes('zipkin'))).toBe(true);
    }
  });

  it('validates credential combinations', () => {
    const section = new OtelConfigSection();
    section.APM_SECRET_TOKEN = 'abc';
    section.APM_API_KEY = 'def';

    expect(section.validate()).toEqual([
      'OTEL__APM_SECRET_TOKEN and OTEL__APM_API_KEY are mutually exclusive',
      'OTEL__APM_SERVER_URL is required when an APM credential is set',
    ]);
  });

  it('validates the Sentry DSN, excluded URL patterns and numeric bounds', () => {
    const section = new OtelConfigSection();
    section.SENTRY_DSN = 'not-a-dsn';
    section.EXCLUDED_URLS = ['('];
    section.TIMEOUT = 0;
    section.METRICS_PULL_PORT = 70000;
    section.METRICS_DURATION_BUCKETS_S = [0.5, 0.1];

    const issues = section.validate();

    expect(issues).toEqual(
      expect.arrayContaining([
        'OTEL__SENTRY_DSN must look like https://<key>@<host>/<project>',
        'OTEL__EXCLUDED_URLS entries must be valid regular expressions',
        'OTEL__TIMEOUT must be at least 0.1 seconds',
        'OTEL__METRICS_PULL_PORT must be an integer between 0 and 65535',
        'OTEL__METRICS_DURATION_BUCKETS_S must be positive and strictly increasing',
      ]),
    );
  });

  it('refuses to run with every signal off and a batch larger than its queue', () => {
    const section = new OtelConfigSection();
    Object.assign(section, { IS_ENABLED: true, TRACES_ENABLED: false, METRICS_ENABLED: false, LOGS_ENABLED: false });
    section.SPAN_BATCH_MAX_QUEUE_SIZE = 10;

    expect(section.validate()).toEqual([
      'OTEL__IS_ENABLED is true but traces, metrics and logs are all disabled',
      'OTEL__SPAN_BATCH_MAX_EXPORT_BATCH_SIZE must not exceed OTEL__SPAN_BATCH_MAX_QUEUE_SIZE',
    ]);
  });

  it('requires some endpoint once enabled', () => {
    const section = new OtelConfigSection();
    section.IS_ENABLED = true;
    section.OTLP_ENDPOINT = '';

    expect(section.validate()).toEqual(['OTEL__OTLP_ENDPOINT must be set when OTEL__IS_ENABLED is true']);

    section.SENTRY_DSN = 'https://abc@o1.ingest.sentry.io/42';
    expect(section.validate()).toEqual([]);
  });

  it.each(SIGNAL_HEADERS)('leaves %s undefined by default', (field) => {
    expect(new OtelConfigSection()[field]).toBeUndefined();
  });

  it.each(SIGNAL_HEADERS)('reads %s from a JSON object or a list of pairs', (field) => {
    const section = new OtelConfigSection();

    Object.assign(section, { [field]: '{"a":"1","b":"2"}' });
    expect(section[field]).toEqual({ a: '1', b: '2' });
    Object.assign(section, { [field]: 'a=1,b=2' });
    expect(section[field]).toEqual({ a: '1', b: '2' });
    Object.assign(section, { [field]: {} });
    expect(section[field]).toEqual({});
    expect(section.validate()).toEqual([]);
  });

  it.each(SIGNAL_HEADERS)('keeps an explicitly empty OTEL__%s through a load', (field) => {
    expect(AppConfig.load({ env: { [`OTEL__${field}`]: '{}' } }).OTEL[field]).toEqual({});
  });

  it.each(SIGNAL_HEADERS)('rejects an unparseable %s', (field) => {
    const section = new OtelConfigSection();
    Object.assign(section, { [field]: 'broken' });

    expect(section.validate()).toEqual([`OTEL__${field} must be a JSON object or a list of key=value pairs`]);
    expect(() => AppConfig.load({ env: { [`OTEL__${field}`]: 'broken' } })).toThrow(
      `OTEL__${field} must be a JSON object or a list of key=value pairs`,
    );
  });

  it.each(['OTLP_HEADERS', ...SIGNAL_HEADERS] as const)('hides %s from keys and JSON', (field) => {
    const section = new OtelConfigSection();
    Object.assign(section, { [field]: { authorization: 'very-secret' } });

    expect(section[field]).toEqual({ authorization: 'very-secret' });
    expect(Object.keys(section)).not.toContain(field);
    expect(JSON.stringify(section)).not.toContain('very-secret');
  });

  it.each(['SPAN', 'LOG'] as const)('shrinks an untouched %s batch size to a smaller queue size on resolve', (kind) => {
    const section = new OtelConfigSection();
    section[`${kind}_BATCH_MAX_QUEUE_SIZE`] = 100;

    section.resolve();

    expect(section[`${kind}_BATCH_MAX_EXPORT_BATCH_SIZE`]).toBe(100);
  });

  it.each(['SPAN', 'LOG'] as const)('leaves an assigned %s batch size alone on resolve', (kind) => {
    const section = new OtelConfigSection();
    section[`${kind}_BATCH_MAX_QUEUE_SIZE`] = 100;

    section.resolve((field) => field === `${kind}_BATCH_MAX_EXPORT_BATCH_SIZE`);

    expect(section[`${kind}_BATCH_MAX_EXPORT_BATCH_SIZE`]).toBe(512);
  });
});
