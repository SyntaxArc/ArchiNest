import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { credentials } from '@grpc/grpc-js';
import { ROOT_CONTEXT, SpanKind, TraceFlags, isSpanContextValid, trace } from '@opentelemetry/api';
import type { TextMapPropagator } from '@opentelemetry/api';
import type { Resource } from '@opentelemetry/resources';
import { SamplingDecision } from '@opentelemetry/sdk-trace';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OtelConfigSection, OtlpCompression, OtlpProtocol, TracesSampler } from '@archinest/core';
import { createLogExporter, createMetricExporter, createSpanExporter } from './exporters.js';
import { compileExcludedUrls, createInstrumentations, isExcludedUrl } from './instrumentations.js';
import { createPropagator } from './propagators.js';
import { createResource, resolveService } from './resource.js';
import { batchOptions, metricViews, spanLimits } from './limits.js';
import { createSampler } from './sampler.js';
import { resolveOtlpTarget } from './otlp-targets.js';

function config(overrides: Partial<OtelConfigSection> = {}): OtelConfigSection {
  return Object.assign(new OtelConfigSection(), overrides);
}

const traceId = '0af7651916cd43dd8448eb211c80319c';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function injected(propagator: TextMapPropagator | null): Record<string, string> {
  const carrier: Record<string, string> = {};
  const withSpan = trace.setSpanContext(ROOT_CONTEXT, { traceId, spanId: '00f067aa0ba902b7', traceFlags: TraceFlags.SAMPLED });
  propagator?.inject(withSpan, carrier, { set: (target, key, value) => void (target[key] = value) });
  return carrier;
}

async function attributesOf(overrides: Partial<OtelConfigSection> = {}): Promise<Resource['attributes']> {
  const resource = createResource(config({ RESOURCE_DETECTORS: [], ...overrides }));
  await resource.waitForAsyncAttributes?.();
  return resource.attributes;
}

function decide(sampler: ReturnType<typeof createSampler>, parentSampled?: boolean): SamplingDecision {
  const parent =
    parentSampled === undefined
      ? ROOT_CONTEXT
      : trace.setSpanContext(ROOT_CONTEXT, {
          traceId,
          spanId: '00f067aa0ba902b7',
          traceFlags: parentSampled ? TraceFlags.SAMPLED : TraceFlags.NONE,
          isRemote: true,
        });
  return sampler.shouldSample(parent, traceId, 'span', SpanKind.INTERNAL, {}, []).decision;
}

describe('createSampler', () => {
  it('maps every sampler name', () => {
    expect(decide(createSampler(config({ TRACES_SAMPLER: TracesSampler.AlwaysOn })))).toBe(SamplingDecision.RECORD_AND_SAMPLED);
    expect(decide(createSampler(config({ TRACES_SAMPLER: TracesSampler.AlwaysOff })))).toBe(SamplingDecision.NOT_RECORD);
  });

  it('honours the ratio for ratio samplers', () => {
    const always = createSampler(config({ TRACES_SAMPLER: TracesSampler.TraceIdRatio, TRACES_SAMPLE_RATIO: 1 }));
    const never = createSampler(config({ TRACES_SAMPLER: TracesSampler.TraceIdRatio, TRACES_SAMPLE_RATIO: 0 }));

    expect(decide(always)).toBe(SamplingDecision.RECORD_AND_SAMPLED);
    expect(decide(never)).toBe(SamplingDecision.NOT_RECORD);
  });

  it('follows the parent decision for parent-based samplers', () => {
    const sampler = createSampler(
      config({ TRACES_SAMPLER: TracesSampler.ParentBasedTraceIdRatio, TRACES_SAMPLE_RATIO: 0 }),
    );

    expect(decide(sampler, true)).toBe(SamplingDecision.RECORD_AND_SAMPLED);
    expect(decide(sampler, false)).toBe(SamplingDecision.NOT_RECORD);
    expect(decide(sampler)).toBe(SamplingDecision.NOT_RECORD);
    expect(decide(createSampler(config({ TRACES_SAMPLER: TracesSampler.ParentBasedAlwaysOn })))).toBe(
      SamplingDecision.RECORD_AND_SAMPLED,
    );
    expect(decide(createSampler(config({ TRACES_SAMPLER: TracesSampler.ParentBasedAlwaysOff })))).toBe(
      SamplingDecision.NOT_RECORD,
    );
  });
});

describe('createPropagator', () => {
  it('injects and extracts the configured formats', () => {
    const propagator = createPropagator(config({ PROPAGATORS: ['tracecontext', 'b3'] }));
    const carrier: Record<string, string> = {};
    const withSpan = trace.setSpanContext(ROOT_CONTEXT, {
      traceId,
      spanId: '00f067aa0ba902b7',
      traceFlags: TraceFlags.SAMPLED,
    });

    propagator?.inject(withSpan, carrier, { set: (target, key, value) => void (target[key] = value) });

    expect(carrier['traceparent']).toBe(`00-${traceId}-00f067aa0ba902b7-01`);
    expect(carrier['b3']).toBe(`${traceId}-00f067aa0ba902b7-1`);
    const extracted = propagator?.extract(ROOT_CONTEXT, carrier, {
      get: (target, key) => target[key],
      keys: (target) => Object.keys(target),
    });
    expect(isSpanContextValid(trace.getSpanContext(extracted ?? ROOT_CONTEXT) ?? { traceId: '', spanId: '', traceFlags: 0 })).toBe(true);
  });

  it('supports multi-header B3 and disables propagation with none', () => {
    const carrier: Record<string, string> = {};
    const propagator = createPropagator(config({ PROPAGATORS: ['b3multi'] }));
    const withSpan = trace.setSpanContext(ROOT_CONTEXT, { traceId, spanId: '00f067aa0ba902b7', traceFlags: TraceFlags.SAMPLED });

    propagator?.inject(withSpan, carrier, { set: (target, key, value) => void (target[key] = value) });

    expect(carrier['x-b3-traceid']).toBe(traceId);
    expect(createPropagator(config({ PROPAGATORS: ['none'] }))).toBeNull();
    expect(createPropagator(config({ PROPAGATORS: [] }))).toBeNull();
  });

  it('skips none and still applies the other formats', () => {
    const propagator = createPropagator(config({ PROPAGATORS: ['b3', 'none'] }));

    expect(propagator?.fields()).toEqual(['b3']);
  });

  it('declares the fields of the configured formats', () => {
    expect(createPropagator(config({ PROPAGATORS: ['tracecontext', 'baggage'] }))?.fields()).toEqual(
      expect.arrayContaining(['traceparent', 'tracestate', 'baggage']),
    );
    expect(createPropagator(config({ PROPAGATORS: ['b3multi'] }))?.fields()).toEqual(
      expect.arrayContaining(['x-b3-traceid', 'x-b3-spanid', 'x-b3-sampled']),
    );
  });

  it('injects only the B3 header when B3 is the only format', () => {
    const carrier = injected(createPropagator(config({ PROPAGATORS: ['b3'] })));

    expect(carrier).toEqual({ b3: `${traceId}-00f067aa0ba902b7-1` });
  });
});

describe('resource', () => {
  it('resolves service identity from the OTEL section', () => {
    expect(resolveService(config({ SERVICE_NAME: 'own', SERVICE_VERSION: '1.2.3', ENVIRONMENT: 'prod' }))).toEqual({
      name: 'own',
      version: '1.2.3',
      environment: 'prod',
    });
    expect(resolveService(config())).toEqual({ name: 'unknown_service', version: undefined, environment: undefined });
  });

  it('builds a resource where explicit attributes beat detected ones', () => {
    const resource = createResource(
      config({
        SERVICE_NAME: 'orders',
        SERVICE_VERSION: '2.0.0',
        ENVIRONMENT: 'production',
        SERVICE_INSTANCE_ID: 'pod-1',
        RESOURCE_ATTRIBUTES: { team: 'core' },
        RESOURCE_DETECTORS: ['service_instance', 'host', 'os'],
      }),
    );

    expect(resource.attributes).toMatchObject({
      'service.name': 'orders',
      'service.version': '2.0.0',
      'deployment.environment.name': 'production',
      'service.instance.id': 'pod-1',
      team: 'core',
    });
    expect(resource.attributes['host.name']).toBeTypeOf('string');
    expect(resource.attributes['os.type']).toBeTypeOf('string');
  });

  it('adds only the detectors that were asked for', () => {
    const resource = createResource(config({ RESOURCE_DETECTORS: [] }));

    expect(resource.attributes['host.name']).toBeUndefined();
    expect(resource.attributes['service.instance.id']).toBeUndefined();
  });
});

describe('resource sources', () => {
  beforeEach(() => {
    vi.stubEnv('OTEL_SERVICE_NAME', undefined);
    vi.stubEnv('OTEL_RESOURCE_ATTRIBUTES', undefined);
  });

  it('always describes the SDK', async () => {
    const attributes = await attributesOf();

    expect(attributes['telemetry.sdk.language']).toBe('nodejs');
    expect(attributes['telemetry.sdk.name']).toBe('opentelemetry');
    expect(attributes['telemetry.sdk.version']).toMatch(/.+/);
  });

  it('calls the service unknown_service when nothing names it', async () => {
    expect((await attributesOf())['service.name']).toBe('unknown_service');
  });

  it('reads the standard resource variables even with the standard settings off', async () => {
    vi.stubEnv('OTEL_RESOURCE_ATTRIBUTES', 'team=core,service.name=from-attrs');

    expect(await attributesOf({ USE_STANDARD_ENV: false })).toMatchObject({ team: 'core', 'service.name': 'from-attrs' });

    vi.stubEnv('OTEL_SERVICE_NAME', 'std');

    expect((await attributesOf({ USE_STANDARD_ENV: false }))['service.name']).toBe('std');
  });

  it('puts the variables above the detectors', async () => {
    vi.stubEnv('OTEL_RESOURCE_ATTRIBUTES', 'host.name=from-env,service.instance.id=env-instance');

    expect(await attributesOf({ RESOURCE_DETECTORS: ['host', 'service_instance'] })).toMatchObject({
      'host.name': 'from-env',
      'service.instance.id': 'env-instance',
    });
  });

  it('puts the resource attributes setting above the variables and explicit settings above both', async () => {
    vi.stubEnv('OTEL_RESOURCE_ATTRIBUTES', 'team=env,zone=a,service.name=x');
    const RESOURCE_ATTRIBUTES = { 'service.name': 'from-settings', team: 'settings', k: 'v' };

    expect(await attributesOf({ RESOURCE_ATTRIBUTES })).toMatchObject({
      'service.name': 'from-settings',
      team: 'settings',
      zone: 'a',
      k: 'v',
    });
    expect((await attributesOf({ RESOURCE_ATTRIBUTES, SERVICE_NAME: 'explicit' }))['service.name']).toBe('explicit');
  });

  it('lets every explicit setting beat the resource attributes setting', async () => {
    const attributes = await attributesOf({
      RESOURCE_ATTRIBUTES: {
        'service.version': 'old',
        'service.instance.id': 'old',
        'deployment.environment.name': 'old',
      },
      SERVICE_VERSION: '3.1.0',
      SERVICE_INSTANCE_ID: 'pod-2',
      ENVIRONMENT: 'staging',
    });

    expect(attributes).toMatchObject({
      'service.version': '3.1.0',
      'service.instance.id': 'pod-2',
      'deployment.environment.name': 'staging',
    });
  });

  it('generates a UUID instance id unless one is set', async () => {
    const RESOURCE_DETECTORS = ['service_instance'];

    expect((await attributesOf({ RESOURCE_DETECTORS }))['service.instance.id']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect((await attributesOf({ RESOURCE_DETECTORS, SERVICE_INSTANCE_ID: 'pod-1' }))['service.instance.id']).toBe('pod-1');
  });

  it('accepts the env detector name, which adds nothing, and tolerates duplicates', async () => {
    vi.stubEnv('OTEL_RESOURCE_ATTRIBUTES', 'team=core');

    expect(await attributesOf({ RESOURCE_DETECTORS: ['env'] })).toEqual(await attributesOf());
    expect((await attributesOf({ RESOURCE_DETECTORS: ['host', 'env', 'host'] }))['host.name']).toBeTypeOf('string');
  });
});

describe('exporters', () => {
  const protocols = [OtlpProtocol.Grpc, OtlpProtocol.HttpProtobuf, OtlpProtocol.HttpJson];

  it.each(protocols)('builds trace, metric and log exporters for %s', async (protocol) => {
    const settings = config({
      PROTOCOL: protocol,
      OTLP_ENDPOINT: 'http://127.0.0.1:4317',
      OTLP_HEADERS: { 'x-token': 'abc' },
      OTLP_COMPRESSION: OtlpCompression.Gzip,
    });
    const target = (signal: 'traces' | 'metrics' | 'logs') => resolveOtlpTarget(settings, signal)!;

    const spans = createSpanExporter(target('traces'), settings);
    const metrics = createMetricExporter(target('metrics'), settings);
    const logs = createLogExporter(target('logs'), settings);

    expect(typeof spans.export).toBe('function');
    expect(typeof metrics.export).toBe('function');
    expect(typeof logs.export).toBe('function');
    for (const exporter of [spans, metrics, logs]) expect(typeof exporter.shutdown).toBe('function');
    await Promise.all([spans.shutdown(), metrics.shutdown(), logs.shutdown()]);
  });
});

describe('exporter credentials', () => {
  const factories = {
    traces: createSpanExporter,
    metrics: createMetricExporter,
    logs: createLogExporter,
  } as const;
  const signals = ['traces', 'metrics', 'logs'] as const;

  async function build(settings: OtelConfigSection, signal: (typeof signals)[number]): Promise<void> {
    await factories[signal](resolveOtlpTarget(settings, signal)!, settings).shutdown();
  }

  function spies() {
    const channel = credentials.createInsecure();
    return {
      insecure: vi.spyOn(credentials, 'createInsecure'),
      ssl: vi.spyOn(credentials, 'createSsl').mockReturnValue(channel),
    };
  }

  describe.each(signals)('of %s', (signal) => {
    it('are insecure for an http endpoint', async () => {
      const { insecure, ssl } = spies();

      await build(config({ OTLP_ENDPOINT: 'http://127.0.0.1:4317' }), signal);

      expect(insecure).toHaveBeenCalled();
      expect(ssl).not.toHaveBeenCalled();
    });

    it('use TLS with the system roots for an https endpoint', async () => {
      const { insecure, ssl } = spies();

      await build(config({ OTLP_ENDPOINT: 'https://127.0.0.1:4317' }), signal);

      expect(ssl).toHaveBeenCalledWith(null, null, null);
      expect(insecure).not.toHaveBeenCalled();
    });
  });

  it('follow the insecure flag over the URL scheme', async () => {
    const { insecure, ssl } = spies();

    await build(config({ OTLP_ENDPOINT: 'https://127.0.0.1:4317', OTLP_INSECURE: true }), 'traces');

    expect(insecure).toHaveBeenCalled();
    expect(ssl).not.toHaveBeenCalled();

    insecure.mockClear();
    await build(config({ OTLP_ENDPOINT: 'http://127.0.0.1:4317', OTLP_INSECURE: false }), 'traces');

    expect(ssl).toHaveBeenCalledOnce();
    expect(insecure).not.toHaveBeenCalled();
  });

  it('let the flag of a signal win over the shared one', async () => {
    const { insecure, ssl } = spies();
    const settings = config({ OTLP_INSECURE: true, TRACES_INSECURE: false });

    await build(settings, 'traces');

    expect(ssl).toHaveBeenCalledOnce();
    expect(insecure).not.toHaveBeenCalled();

    ssl.mockClear();
    await build(settings, 'metrics');

    expect(insecure).toHaveBeenCalled();
    expect(ssl).not.toHaveBeenCalled();
  });

  describe('from certificate files', () => {
    let directory: string;

    beforeEach(() => {
      directory = mkdtempSync(join(tmpdir(), 'otlp-tls-'));
      for (const name of ['ca', 'cert', 'key', 'metrics-ca']) writeFileSync(join(directory, name), `${name} contents`);
    });

    afterEach(() => {
      rmSync(directory, { recursive: true, force: true });
    });

    const contents = (name: string): Buffer => Buffer.from(`${name} contents`);
    const withFiles = (): OtelConfigSection =>
      config({
        OTLP_ENDPOINT: 'https://127.0.0.1:4317',
        OTLP_CERTIFICATE: join(directory, 'ca'),
        OTLP_CLIENT_CERTIFICATE: join(directory, 'cert'),
        OTLP_CLIENT_KEY: join(directory, 'key'),
        METRICS_CERTIFICATE: join(directory, 'metrics-ca'),
      });

    it('pass the CA, client key and client certificate', async () => {
      const { ssl } = spies();

      await build(withFiles(), 'traces');

      expect(ssl).toHaveBeenCalledWith(contents('ca'), contents('key'), contents('cert'));
    });

    it('take the CA of a signal for that signal only', async () => {
      const { ssl } = spies();
      const settings = withFiles();

      await build(settings, 'metrics');
      await build(settings, 'logs');

      expect(ssl.mock.calls).toEqual([
        [contents('metrics-ca'), contents('key'), contents('cert')],
        [contents('ca'), contents('key'), contents('cert')],
      ]);
    });
  });

  it.each([OtlpProtocol.Grpc, OtlpProtocol.HttpProtobuf])('fail on a missing certificate file for %s', (protocol) => {
    const settings = config({
      PROTOCOL: protocol,
      OTLP_ENDPOINT: 'https://127.0.0.1:4317',
      OTLP_CERTIFICATE: '/nowhere/ca.pem',
    });

    for (const signal of signals) {
      expect(() => factories[signal](resolveOtlpTarget(settings, signal)!, settings)).toThrow(/ENOENT/);
    }
  });
});

describe('instrumentations', () => {
  it('creates the requested instrumentations and reports unavailable optional ones', () => {
    const { instrumentations, report } = createInstrumentations(
      config({ INSTRUMENTATIONS: ['http', 'grpc', 'nestjs', 'pg', 'mysql2', 'ioredis', 'redis', 'undici', 'aws-sdk', 'cassandra-driver', 'kafka', 'typeorm', 'prisma'] }),
    );

    expect(report.enabled).toEqual(expect.arrayContaining(['http', 'grpc', 'nestjs', 'pg', 'mysql2', 'ioredis', 'redis', 'undici', 'aws-sdk', 'cassandra-driver', 'kafka']));
    expect(instrumentations.length).toBe(report.enabled.length);
    for (const instrumentation of instrumentations) instrumentation.disable();
  });

  it('creates nothing for an empty selection', () => {
    expect(createInstrumentations(config({ INSTRUMENTATIONS: [] })).report).toEqual({ enabled: [], unavailable: [] });
  });

  it('matches excluded URLs by regular expression against the path only', () => {
    const patterns = compileExcludedUrls(['^/health', 'swagger', '']);

    expect(isExcludedUrl('/health/ready?x=1', patterns)).toBe(true);
    expect(isExcludedUrl('/docs/swagger-ui', patterns)).toBe(true);
    expect(isExcludedUrl('/orders?next=/health', patterns)).toBe(false);
    expect(isExcludedUrl(undefined, patterns)).toBe(false);
    expect(patterns).toHaveLength(2);
  });
});

describe('signal settings', () => {
  it('replaces the shared headers with the headers of the signal', () => {
    const settings = config({ OTLP_HEADERS: { a: '1' }, TRACES_HEADERS: { b: '2' } });

    expect(resolveOtlpTarget(settings, 'traces')?.headers).toEqual({ b: '2' });
    expect(resolveOtlpTarget(settings, 'metrics')?.headers).toEqual({ a: '1' });
  });

  it('reads the TLS files of a signal and fails on a missing one', () => {
    const settings = config({ PROTOCOL: OtlpProtocol.HttpProtobuf, TRACES_CERTIFICATE: '/nowhere/ca.pem' });

    expect(() => createSpanExporter(resolveOtlpTarget(settings, 'traces')!, settings)).toThrow(/ENOENT/);
    expect(() => createMetricExporter(resolveOtlpTarget(settings, 'metrics')!, settings)).not.toThrow();
  });

  it('maps the batch sizes of spans and logs', () => {
    const settings = config({ SPAN_BATCH_MAX_QUEUE_SIZE: 10, LOG_BATCH_SCHEDULE_DELAY_MS: 7 });

    expect(batchOptions(settings, 'SPAN')).toMatchObject({ maxQueueSize: 10, scheduledDelayMillis: 5000 });
    expect(batchOptions(settings, 'LOG')).toMatchObject({ maxQueueSize: 4096, scheduledDelayMillis: 7 });
  });

  it('maps span limits, with the general attribute limits as the fallback', () => {
    expect(spanLimits(config())).toEqual({});
    expect(spanLimits(config({ ATTRIBUTE_COUNT_LIMIT: 5, SPAN_EVENT_COUNT_LIMIT: 2 }))).toEqual({
      attributeCountLimit: 5,
      attributePerEventCountLimit: 5,
      attributePerLinkCountLimit: 5,
      eventCountLimit: 2,
    });
    expect(spanLimits(config({ ATTRIBUTE_COUNT_LIMIT: 5, SPAN_ATTRIBUTE_COUNT_LIMIT: 9 })).attributeCountLimit).toBe(9);
  });

  it('turns the cardinality limit into a view', () => {
    expect(metricViews(config())).toEqual([]);
    expect(metricViews(config({ METRICS_CARDINALITY_LIMIT: 3 }))).toEqual([{ instrumentName: '*', aggregationCardinalityLimit: 3 }]);
  });
});
