import { describe, expect, it } from 'vitest';
import { ObservabilityConfigSection, OtlpProtocol, TracesSampler } from '../configs/index.js';
import { applyStandardEnv } from './standard-env.js';
import { loadObservabilityConfig } from './load-config.js';

describe('applyStandardEnv', () => {
  it('fills settings that are still at their defaults from OTEL_* variables', () => {
    const section = applyStandardEnv(new ObservabilityConfigSection(), {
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
    expect(section.OTLP_HEADERS).toEqual(['a=1', 'b=2']);
    expect(section.TRACES_ENDPOINT).toBe('http://t:4318/v1/traces');
    expect(section.OTLP_COMPRESSION).toBe('gzip');
    expect(section.OTLP_TIMEOUT_MS).toBe(5000);
    expect(section.TRACES_SAMPLER).toBe(TracesSampler.TraceIdRatio);
    expect(section.TRACES_SAMPLE_RATIO).toBe(0.25);
    expect(section.PROPAGATORS).toEqual(['tracecontext', 'b3']);
    expect(section.RESOURCE_ATTRIBUTES).toEqual(['team=core', 'tier=1']);
    expect(section.METRIC_EXPORT_INTERVAL_MS).toBe(15000);
  });

  it('never overrides a value set through the section itself', () => {
    const section = new ObservabilityConfigSection();
    section.SERVICE_NAME = 'explicit';
    section.OTLP_HEADERS = ['mine=1'];

    applyStandardEnv(section, { OTEL_SERVICE_NAME: 'from-env', OTEL_EXPORTER_OTLP_HEADERS: 'other=2' });

    expect(section.SERVICE_NAME).toBe('explicit');
    expect(section.OTLP_HEADERS).toEqual(['mine=1']);
  });

  it('ignores invalid standard values', () => {
    const section = applyStandardEnv(new ObservabilityConfigSection(), {
      OTEL_EXPORTER_OTLP_PROTOCOL: 'smoke-signals',
      OTEL_TRACES_SAMPLER: 'jaeger_remote',
      OTEL_TRACES_SAMPLER_ARG: '7',
      OTEL_EXPORTER_OTLP_TIMEOUT: 'soon',
    });

    expect(section).toEqual(new ObservabilityConfigSection());
  });

  it('lets OTEL_SDK_DISABLED switch everything off', () => {
    const section = new ObservabilityConfigSection();
    section.IS_ENABLED = true;

    applyStandardEnv(section, { OTEL_SDK_DISABLED: 'true' });

    expect(section.IS_ENABLED).toBe(false);
  });
});

describe('loadObservabilityConfig', () => {
  it('reads APP, LOGGING and OTEL sections from SECTION__FIELD variables', () => {
    const config = loadObservabilityConfig({
      APP__NAME: 'orders',
      LOGGING__JSON: 'true',
      OTEL__IS_ENABLED: 'true',
      OTEL__SENTRY_DSN: 'https://k@o1.ingest.sentry.io/2',
    });

    expect(config.APP.NAME).toBe('orders');
    expect(config.LOGGING.JSON).toBe(true);
    expect(config.OTEL.IS_ENABLED).toBe(true);
    expect(config.OTEL.SENTRY_DSN).toBe('https://k@o1.ingest.sentry.io/2');
  });

  it('applies standard variables only when USE_STANDARD_ENV is on', () => {
    const env = { OTEL_SERVICE_NAME: 'std' };

    expect(loadObservabilityConfig(env).OTEL.SERVICE_NAME).toBe('');
    expect(loadObservabilityConfig({ ...env, OTEL__USE_STANDARD_ENV: 'true' }).OTEL.SERVICE_NAME).toBe('std');
  });

  it('fails on invalid configuration', () => {
    expect(() => loadObservabilityConfig({ OTEL__PROTOCOL: 'nope' })).toThrow(/OTEL__PROTOCOL/);
  });
});
