import { describe, expect, it } from 'vitest';
import { OtelConfigSection, OtlpProtocol, TracesSampler } from '@archinest/core';
import { applyStandardEnv } from './standard-env.js';
import { loadObservabilityConfig } from './load-config.js';

describe('applyStandardEnv', () => {
  it('fills settings that are still at their defaults from OTEL_* variables', () => {
    const section = applyStandardEnv(new OtelConfigSection(), {
      OTEL_SERVICE_NAME: 'billing',
      OTEL_EXPORTER_OTLP_ENDPOINT: 'http://collector:4318',
      OTEL_EXPORTER_OTLP_PROTOCOL: 'http/protobuf',
      OTEL_EXPORTER_OTLP_HEADERS: 'a=1,b=2',
      OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: 'http://t:4318/v1/traces',
      OTEL_EXPORTER_OTLP_COMPRESSION: 'gzip',
      OTEL_EXPORTER_OTLP_TIMEOUT: '5000',
      OTEL_TRACES_SAMPLER: 'traceidratio',
      OTEL_TRACES_SAMPLER_ARG: '0.25',
      OTEL_PROPAGATORS: 'tracecontext,b3',
      OTEL_RESOURCE_ATTRIBUTES: 'team=core,tier=1',
      OTEL_METRIC_EXPORT_INTERVAL: '15000',
    });

    expect(section.SERVICE_NAME).toBe('billing');
    expect(section.OTLP_ENDPOINT).toBe('http://collector:4318');
    expect(section.PROTOCOL).toBe(OtlpProtocol.HttpProtobuf);
    expect(section.OTLP_HEADERS).toEqual({ a: '1', b: '2' });
    expect(section.TRACES_ENDPOINT).toBe('http://t:4318/v1/traces');
    expect(section.OTLP_COMPRESSION).toBe('gzip');
    expect(section.TIMEOUT).toBe(5);
    expect(section.TRACES_SAMPLER).toBe(TracesSampler.TraceIdRatio);
    expect(section.TRACES_SAMPLE_RATIO).toBe(0.25);
    expect(section.PROPAGATORS).toEqual(['tracecontext', 'b3']);
    expect(section.RESOURCE_ATTRIBUTES).toEqual({ team: 'core', tier: '1' });
    expect(section.METRIC_EXPORT_INTERVAL_MS).toBe(15000);
  });

  it('never overrides a value set through the section itself', () => {
    const section = new OtelConfigSection();
    section.SERVICE_NAME = 'explicit';
    section.OTLP_HEADERS = { mine: '1' };

    applyStandardEnv(section, { OTEL_SERVICE_NAME: 'from-env', OTEL_EXPORTER_OTLP_HEADERS: 'other=2' });

    expect(section.SERVICE_NAME).toBe('explicit');
    expect(section.OTLP_HEADERS).toEqual({ mine: '1' });
  });

  it('fills per-signal headers, TLS files, batch sizes and limits', () => {
    const section = applyStandardEnv(new OtelConfigSection(), {
      OTEL_EXPORTER_OTLP_METRICS_HEADERS: 'tenant=org',
      OTEL_EXPORTER_OTLP_CERTIFICATE: '/tls/ca.pem',
      OTEL_EXPORTER_OTLP_METRICS_CLIENT_KEY: '/tls/m.key',
      OTEL_EXPORTER_OTLP_METRICS_CLIENT_CERTIFICATE: '/tls/m.pem',
      OTEL_EXPORTER_OTLP_LOGS_INSECURE: 'TRUE',
      OTEL_BSP_MAX_QUEUE_SIZE: '100',
      OTEL_BLRP_SCHEDULE_DELAY: '250',
      OTEL_SPAN_ATTRIBUTE_COUNT_LIMIT: '30',
      OTEL_SPAN_LINK_COUNT_LIMIT: '0',
    });

    expect(section.METRICS_HEADERS).toEqual({ tenant: 'org' });
    expect(section.TRACES_HEADERS).toEqual({});
    expect(section.OTLP_CERTIFICATE).toBe('/tls/ca.pem');
    expect(section.METRICS_CLIENT_KEY).toBe('/tls/m.key');
    expect(section.METRICS_CLIENT_CERTIFICATE).toBe('/tls/m.pem');
    expect(section.LOGS_INSECURE).toBe(true);
    expect(section.OTLP_INSECURE).toBeUndefined();
    expect(section.SPAN_BATCH_MAX_QUEUE_SIZE).toBe(100);
    expect(section.SPAN_BATCH_MAX_EXPORT_BATCH_SIZE).toBe(100);
    expect(section.LOG_BATCH_SCHEDULE_DELAY_MS).toBe(250);
    expect(section.SPAN_ATTRIBUTE_COUNT_LIMIT).toBe(30);
    expect(section.SPAN_LINK_COUNT_LIMIT).toBe(0);
  });

  it('ignores invalid standard values', () => {
    const section = applyStandardEnv(new OtelConfigSection(), {
      OTEL_EXPORTER_OTLP_PROTOCOL: 'smoke-signals',
      OTEL_TRACES_SAMPLER: 'jaeger_remote',
      OTEL_TRACES_SAMPLER_ARG: '7',
      OTEL_EXPORTER_OTLP_TIMEOUT: 'soon',
    });

    expect(section).toEqual(new OtelConfigSection());
  });

  it('lets OTEL_SDK_DISABLED switch everything off', () => {
    const section = new OtelConfigSection();
    section.IS_ENABLED = true;

    applyStandardEnv(section, { OTEL_SDK_DISABLED: 'true' });

    expect(section.IS_ENABLED).toBe(false);
  });
});

describe('loadObservabilityConfig', () => {
  it('loads a full config from the environment it is given', async () => {
    const config = await loadObservabilityConfig({
      env: {
        APP_NAME: 'orders',
        LOGGING__JSON: 'true',
        OTEL__IS_ENABLED: 'true',
        OTEL__SENTRY_DSN: 'https://k@o1.ingest.sentry.io/2',
      },
    });

    expect(config.OTEL.SERVICE_NAME).toBe('orders');
    expect(config.LOGGING.JSON).toBe(true);
    expect(config.OTEL.IS_ENABLED).toBe(true);
    expect(config.OTEL.SENTRY_DSN).toBe('https://k@o1.ingest.sentry.io/2');
  });

  it('applies standard variables only when USE_STANDARD_ENV is on', async () => {
    const env = { APP_NAME: 'orders', OTEL_SERVICE_NAME: 'std' };

    expect((await loadObservabilityConfig({ env })).OTEL.SERVICE_NAME).toBe('orders');
    const standard = await loadObservabilityConfig({ env: { ...env, OTEL__USE_STANDARD_ENV: 'true' } });
    expect(standard.OTEL.SERVICE_NAME).toBe('std');
  });

  it('fails on invalid configuration', async () => {
    await expect(loadObservabilityConfig({ env: { OTEL__PROTOCOL: 'nope' } })).rejects.toThrow(/OTEL__PROTOCOL/);
  });
});
