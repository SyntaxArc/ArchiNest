import { describe, expect, it } from 'vitest';
import { OtelConfigSection, OtlpProtocol } from '@archinest/core';
import { parseSentryDsn, resolveOtlpTarget, sentryAuthHeader, sentryOtlpUrl } from './otlp-targets.js';

function config(overrides: Partial<OtelConfigSection> = {}): OtelConfigSection {
  return Object.assign(new OtelConfigSection(), overrides);
}

describe('resolveOtlpTarget', () => {
  it('uses the shared endpoint as-is for gRPC', () => {
    const target = resolveOtlpTarget(config({ OTLP_ENDPOINT: 'http://collector:4317' }), 'traces');

    expect(target).toMatchObject({ url: 'http://collector:4317', protocol: 'grpc', source: 'otlp-endpoint' });
  });

  it('appends the signal path to the shared endpoint for HTTP protocols', () => {
    const base = config({ OTLP_ENDPOINT: 'http://collector:4318/', PROTOCOL: OtlpProtocol.HttpProtobuf });

    expect(resolveOtlpTarget(base, 'traces')?.url).toBe('http://collector:4318/v1/traces');
    expect(resolveOtlpTarget(base, 'metrics')?.url).toBe('http://collector:4318/v1/metrics');
    expect(resolveOtlpTarget(base, 'logs')?.url).toBe('http://collector:4318/v1/logs');
  });

  it('keeps a path prefix on the shared endpoint', () => {
    const base = config({ OTLP_ENDPOINT: 'https://gateway.example/otlp', PROTOCOL: OtlpProtocol.HttpJson });

    expect(resolveOtlpTarget(base, 'traces')?.url).toBe('https://gateway.example/otlp/v1/traces');
  });

  it('prefers a per-signal endpoint untouched', () => {
    const target = resolveOtlpTarget(
      config({ PROTOCOL: OtlpProtocol.HttpProtobuf, TRACES_ENDPOINT: 'http://tempo:4318/custom/traces' }),
      'traces',
    );

    expect(target).toMatchObject({ url: 'http://tempo:4318/custom/traces', source: 'signal-endpoint' });
    expect(resolveOtlpTarget(config({ PROTOCOL: OtlpProtocol.HttpProtobuf }), 'metrics')?.url).toBe(
      'http://localhost:4317/v1/metrics',
    );
  });

  it('parses shared headers', () => {
    const target = resolveOtlpTarget(config({ OTLP_HEADERS: { 'x-team': 'core', authorization: 'Basic abc==' } }), 'logs');

    expect(target?.headers).toEqual({ 'x-team': 'core', authorization: 'Basic abc==' });
  });

  it('gives every signal the shared headers while it has none of its own', () => {
    const settings = config({ OTLP_HEADERS: { x: 'shared' } });

    expect(settings.TRACES_HEADERS).toBeUndefined();
    expect(settings.METRICS_HEADERS).toBeUndefined();
    expect(settings.LOGS_HEADERS).toBeUndefined();
    for (const signal of ['traces', 'metrics', 'logs'] as const) {
      expect(resolveOtlpTarget(settings, signal)?.headers).toEqual({ x: 'shared' });
    }
  });

  it('sends no headers for a signal whose headers are empty', () => {
    const settings = config({ OTLP_HEADERS: { x: 'shared' }, TRACES_HEADERS: {} });

    expect(resolveOtlpTarget(settings, 'traces')?.headers).toEqual({});
    expect(resolveOtlpTarget(settings, 'metrics')?.headers).toEqual({ x: 'shared' });
    expect(resolveOtlpTarget(settings, 'logs')?.headers).toEqual({ x: 'shared' });
  });

  it('replaces the shared headers of one signal without merging them', () => {
    const settings = config({ OTLP_HEADERS: { x: 'shared' }, METRICS_HEADERS: { a: '1' } });

    expect(resolveOtlpTarget(settings, 'metrics')?.headers).toEqual({ a: '1' });
    expect(resolveOtlpTarget(settings, 'traces')?.headers).toEqual({ x: 'shared' });
    expect(resolveOtlpTarget(settings, 'logs')?.headers).toEqual({ x: 'shared' });
  });

  it('returns a copy of the configured headers', () => {
    const settings = config({ OTLP_HEADERS: { x: 'shared' }, LOGS_HEADERS: { a: '1' } });
    const traces = resolveOtlpTarget(settings, 'traces')!;
    const logs = resolveOtlpTarget(settings, 'logs')!;

    traces.headers['added'] = 'value';
    logs.headers['added'] = 'value';

    expect(settings.OTLP_HEADERS).toEqual({ x: 'shared' });
    expect(settings.LOGS_HEADERS).toEqual({ a: '1' });
  });

  it('points at an Elastic APM server with a bearer secret token', () => {
    const target = resolveOtlpTarget(
      config({ APM_SERVER_URL: 'https://apm.example:8200', APM_SECRET_TOKEN: 's3cret' }),
      'traces',
    );

    expect(target).toMatchObject({
      url: 'https://apm.example:8200',
      protocol: 'grpc',
      source: 'apm',
      headers: { Authorization: 'Bearer s3cret' },
    });
  });

  it('uses an ApiKey header and signal paths for APM over HTTP', () => {
    const target = resolveOtlpTarget(
      config({ APM_SERVER_URL: 'https://apm.example:8200', APM_API_KEY: 'k', PROTOCOL: OtlpProtocol.HttpProtobuf }),
      'metrics',
    );

    expect(target).toMatchObject({ url: 'https://apm.example:8200/v1/metrics', headers: { Authorization: 'ApiKey k' } });
  });

  it('derives Sentry OTLP endpoints and auth from the DSN for traces and logs', () => {
    const dsn = 'https://abc123@o42.ingest.sentry.io/7';
    const traces = resolveOtlpTarget(config({ SENTRY_DSN: dsn }), 'traces');
    const logs = resolveOtlpTarget(config({ SENTRY_DSN: dsn }), 'logs');

    expect(traces).toMatchObject({
      url: 'https://o42.ingest.sentry.io/api/7/integration/otlp/v1/traces',
      protocol: 'http/protobuf',
      source: 'sentry',
      headers: { 'x-sentry-auth': 'sentry sentry_key=abc123' },
    });
    expect(logs?.url).toBe('https://o42.ingest.sentry.io/api/7/integration/otlp/v1/logs');
  });

  it('exports no metrics to Sentry, which has no OTLP metrics intake', () => {
    expect(resolveOtlpTarget(config({ SENTRY_DSN: 'https://abc@o1.ingest.sentry.io/1' }), 'metrics')).toBeUndefined();
  });

  it('lets an explicit per-signal endpoint override Sentry, so metrics can go to a collector', () => {
    const target = resolveOtlpTarget(
      config({ SENTRY_DSN: 'https://abc@o1.ingest.sentry.io/1', METRICS_ENDPOINT: 'http://collector:4317' }),
      'metrics',
    );

    expect(target).toMatchObject({ url: 'http://collector:4317', source: 'signal-endpoint' });
  });

  it('prefers Sentry over APM for traces when both are set', () => {
    const target = resolveOtlpTarget(
      config({ SENTRY_DSN: 'https://abc@o1.ingest.sentry.io/1', APM_SERVER_URL: 'https://apm:8200' }),
      'traces',
    );

    expect(target?.source).toBe('sentry');
    expect(
      resolveOtlpTarget(
        config({ SENTRY_DSN: 'https://abc@o1.ingest.sentry.io/1', APM_SERVER_URL: 'https://apm:8200' }),
        'metrics',
      )?.source,
    ).toBe('apm');
  });
});

describe('Sentry DSN helpers', () => {
  it('parses key, host, project and a self-hosted path prefix', () => {
    expect(parseSentryDsn('https://key@sentry.internal/prefix/12')).toEqual({
      publicKey: 'key',
      host: 'sentry.internal',
      projectId: '12',
      origin: 'https://sentry.internal/prefix',
    });
    expect(sentryOtlpUrl('https://key@sentry.internal/prefix/12', 'traces')).toBe(
      'https://sentry.internal/prefix/api/12/integration/otlp/v1/traces',
    );
    expect(sentryAuthHeader('https://key@sentry.internal/12')).toEqual({ 'x-sentry-auth': 'sentry sentry_key=key' });
  });

  it('rejects a DSN without a key or project', () => {
    expect(() => parseSentryDsn('https://sentry.internal/12')).toThrow(TypeError);
    expect(() => parseSentryDsn('https://key@sentry.internal')).toThrow(TypeError);
  });
});
