import { ROOT_CONTEXT, SpanKind, TraceFlags, isSpanContextValid, trace } from '@opentelemetry/api';
import { SamplingDecision } from '@opentelemetry/sdk-trace';
import { describe, expect, it } from 'vitest';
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
    await Promise.all([spans.shutdown(), metrics.shutdown(), logs.shutdown()]);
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
