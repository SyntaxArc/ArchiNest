import { BaseConfig, ConfigError, buildConfig } from '@archinest/core';
import { describe, expect, it } from 'vitest';
import { LogsExporter, MetricsExporter, ObservabilityConfigSection, OtlpProtocol, TracesSampler } from './index.js';

class AppConfig extends BaseConfig {
  OTEL = new ObservabilityConfigSection();
}

describe('ObservabilityConfigSection', () => {
  it('is disabled by default and mirrors the documented defaults', () => {
    const section = new ObservabilityConfigSection();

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
    const config = buildConfig(AppConfig, {
      OTEL__IS_ENABLED: 'true',
      OTEL__SERVICE_NAME: 'orders',
      OTEL__PROTOCOL: 'http/protobuf',
      OTEL__OTLP_ENDPOINT: 'http://collector:4318',
      OTEL__OTLP_HEADERS: 'x-team=core, x-env=prod',
      OTEL__TRACES_SAMPLE_RATIO: '0.5',
      OTEL__METRICS_ENABLED: 'false',
      OTEL__INSTRUMENTATIONS: 'http,pg',
    });

    expect(config.OTEL.IS_ENABLED).toBe(true);
    expect(config.OTEL.SERVICE_NAME).toBe('orders');
    expect(config.OTEL.PROTOCOL).toBe(OtlpProtocol.HttpProtobuf);
    expect(config.OTEL.OTLP_HEADERS).toEqual(['x-team=core', 'x-env=prod']);
    expect(config.OTEL.TRACES_SAMPLE_RATIO).toBe(0.5);
    expect(config.OTEL.METRICS_ENABLED).toBe(false);
    expect(config.OTEL.INSTRUMENTATIONS).toEqual(['http', 'pg']);
  });

  it('rejects invalid values at load time with every issue listed', () => {
    const load = (): AppConfig =>
      buildConfig(AppConfig, {
        OTEL__PROTOCOL: 'carrier-pigeon',
        OTEL__TRACES_SAMPLE_RATIO: '1.5',
        OTEL__OTLP_ENDPOINT: 'localhost:4317',
        OTEL__PROPAGATORS: 'tracecontext,zipkin',
      });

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
    const section = new ObservabilityConfigSection();
    section.APM_SECRET_TOKEN = 'abc';
    section.APM_API_KEY = 'def';

    expect(section.validate()).toEqual([
      'OTEL__APM_SECRET_TOKEN and OTEL__APM_API_KEY are mutually exclusive',
      'OTEL__APM_SERVER_URL is required when an APM credential is set',
    ]);
  });

  it('validates the Sentry DSN, header pairs, excluded URL patterns and numeric bounds', () => {
    const section = new ObservabilityConfigSection();
    section.SENTRY_DSN = 'not-a-dsn';
    section.OTLP_HEADERS = ['broken'];
    section.RESOURCE_ATTRIBUTES = ['=x'];
    section.EXCLUDED_URLS = ['('];
    section.OTLP_TIMEOUT_MS = 0;
    section.METRICS_PULL_PORT = 70000;
    section.METRICS_DURATION_BUCKETS_S = ['0.1', 'abc'];

    const issues = section.validate();

    expect(issues).toEqual(
      expect.arrayContaining([
        'OTEL__SENTRY_DSN must look like https://<key>@<host>/<project>',
        'OTEL__OTLP_HEADERS entries must look like key=value',
        'OTEL__RESOURCE_ATTRIBUTES entries must look like key=value',
        'OTEL__EXCLUDED_URLS entries must be valid regular expressions',
        'OTEL__OTLP_TIMEOUT_MS must be a positive integer',
        'OTEL__METRICS_PULL_PORT must be an integer between 0 and 65535',
        'OTEL__METRICS_DURATION_BUCKETS_S must contain non-negative numbers',
      ]),
    );
  });

  it('requires some endpoint once enabled', () => {
    const section = new ObservabilityConfigSection();
    section.IS_ENABLED = true;
    section.OTLP_ENDPOINT = '';

    expect(section.validate()).toEqual(['OTEL__OTLP_ENDPOINT must be set when OTEL__IS_ENABLED is true']);

    section.SENTRY_DSN = 'https://abc@o1.ingest.sentry.io/42';
    expect(section.validate()).toEqual([]);
  });
});
