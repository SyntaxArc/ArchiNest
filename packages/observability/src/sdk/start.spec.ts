import { metrics, trace } from '@opentelemetry/api';
import { Logger } from '@nestjs/common';
import type { SpanProcessor } from '@opentelemetry/sdk-trace';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LogsExporter, MetricsExporter, OtelConfigSection, OtlpProtocol } from '@archinest/core';
import { InMemoryTelemetry, ManualMetricReader } from '../testing/index.js';
import {
  flushObservability,
  getObservability,
  isObservabilityStarted,
  shutdownObservability,
  startObservability,
} from './start.js';
import type { StartObservabilityOptions } from './start.js';

afterEach(async () => {
  await shutdownObservability();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

function section(overrides: Partial<OtelConfigSection> = {}): OtelConfigSection {
  return Object.assign(new OtelConfigSection(), { IS_ENABLED: true, RESOURCE_DETECTORS: [], ...overrides });
}

function bare(): StartObservabilityOptions {
  return { instrumentations: false, spanProcessors: [], metricReaders: [], logRecordProcessors: [] };
}

describe('startObservability', () => {
  it('does nothing while the master switch is off', () => {
    const handle = startObservability(new OtelConfigSection());

    expect(handle.started).toBe(false);
    expect(isObservabilityStarted()).toBe(false);
    expect(trace.getTracer('x').startSpan('noop').isRecording()).toBe(false);
  });

  it('records spans, metrics and log records into the supplied processors', async () => {
    const telemetry = new InMemoryTelemetry();
    telemetry.start();

    const span = trace.getTracer('test').startSpan('work');
    span.end();
    metrics.getMeter('test').createCounter('hits').add(2);

    expect(telemetry.spans.map((item) => item.name)).toEqual(['work']);
    expect((await telemetry.metric('hits'))?.dataPoints[0]?.value).toBe(2);
    expect(telemetry.spans[0]?.resource.attributes['service.name']).toBe('test-service');
  });

  it('is idempotent and returns the running handle', () => {
    const telemetry = new InMemoryTelemetry();
    const first = telemetry.start();
    const second = startObservability(new OtelConfigSection());

    expect(second).toBe(first);
    expect(getObservability()).toBe(first);
  });

  it('can be restarted after shutdown', async () => {
    const first = new InMemoryTelemetry();
    first.start();
    await first.stop();
    expect(isObservabilityStarted()).toBe(false);

    const second = new InMemoryTelemetry();
    second.start();
    trace.getTracer('test').startSpan('again').end();

    expect(second.spans.map((item) => item.name)).toEqual(['again']);
    expect(first.spans).toEqual([]);
  });

  it('flushes on demand', async () => {
    const telemetry = new InMemoryTelemetry();
    telemetry.start();

    await expect(flushObservability()).resolves.toBeUndefined();
    await expect(getObservability()?.forceFlush()).resolves.toBeUndefined();
  });

  it('builds config-driven exporters when nothing is supplied and reports the targets', async () => {
    const config = Object.assign(new OtelConfigSection(), {
      IS_ENABLED: true,
      SERVICE_NAME: 'orders',
      PROTOCOL: OtlpProtocol.HttpProtobuf,
      OTLP_ENDPOINT: 'http://127.0.0.1:1',
      LOGS_EXPORTER: LogsExporter.Otlp,
      INSTRUMENTATIONS: [],
      RESOURCE_DETECTORS: [],
    });

    const handle = startObservability(config);

    expect(handle.started).toBe(true);
    expect(handle.logsExportEnabled).toBe(true);
    expect(handle.targets.traces?.url).toBe('http://127.0.0.1:1/v1/traces');
    expect(handle.targets.metrics?.url).toBe('http://127.0.0.1:1/v1/metrics');
    expect(handle.targets.logs?.url).toBe('http://127.0.0.1:1/v1/logs');
    expect(handle.resource?.attributes['service.name']).toBe('orders');
  });

  it('skips signals that are disabled', () => {
    const config = Object.assign(new OtelConfigSection(), {
      IS_ENABLED: true,
      TRACES_ENABLED: false,
      METRICS_ENABLED: false,
      LOGS_ENABLED: false,
      INSTRUMENTATIONS: [],
      RESOURCE_DETECTORS: [],
    });

    const handle = startObservability(config);

    expect(handle.targets).toEqual({});
    expect(handle.logsExportEnabled).toBe(false);
    expect(trace.getTracer('x').startSpan('noop').isRecording()).toBe(false);
  });

  it('serves Prometheus text from the pull exporter', async () => {
    const config = Object.assign(new OtelConfigSection(), {
      IS_ENABLED: true,
      TRACES_ENABLED: false,
      LOGS_ENABLED: false,
      METRICS_EXPORTER: MetricsExporter.Pull,
      METRICS_PULL_HOST: '127.0.0.1',
      METRICS_PULL_PORT: 18199,
      INSTRUMENTATIONS: [],
      RESOURCE_DETECTORS: [],
    });
    startObservability(config);
    metrics.getMeter('test').createCounter('pull_hits').add(3);

    const body = await retry(async () => (await fetch('http://127.0.0.1:18199/metrics')).text());

    expect(body).toContain('pull_hits');
  });

  it('logs a failed start, lets the application run and tries again later', () => {
    vi.useFakeTimers();
    const errors = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const config = Object.assign(new OtelConfigSection(), {
      IS_ENABLED: true,
      OTLP_ENDPOINT: 'not a url',
      PROTOCOL: OtlpProtocol.HttpJson,
      INSTRUMENTATIONS: [],
      RESOURCE_DETECTORS: [],
    });

    expect(startObservability(config).started).toBe(false);
    expect(errors).toHaveBeenCalledWith(expect.stringContaining('failed to start'), expect.any(String));

    config.OTLP_ENDPOINT = 'http://127.0.0.1:1';
    vi.advanceTimersByTime(30_000);

    expect(isObservabilityStarted()).toBe(true);
    errors.mockRestore();
    vi.useRealTimers();
  });
});

describe('shutdownObservability', () => {
  it('resolves and warns when a processor cannot export the last telemetry', async () => {
    const warnings = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const failing: SpanProcessor = {
      onStart: () => {},
      onEnd: () => {},
      forceFlush: async () => {},
      shutdown: async () => {
        throw new Error('collector gone');
      },
    };
    startObservability(section(), { ...bare(), spanProcessors: [failing] });

    await expect(shutdownObservability()).resolves.toBeUndefined();

    expect(warnings).toHaveBeenCalledWith(
      expect.stringMatching(/OpenTelemetry could not export the last telemetry.*collector gone/),
    );
  });

  it('resets the globals', async () => {
    new InMemoryTelemetry().start();
    expect(trace.getTracer('x').startSpan('before').isRecording()).toBe(true);

    await shutdownObservability();

    expect(isObservabilityStarted()).toBe(false);
    expect(trace.getTracer('x').startSpan('after').isRecording()).toBe(false);
  });
});

describe('providers', () => {
  it('are not created for a signal without processors', async () => {
    const reader = new ManualMetricReader();
    startObservability(section({ SYSTEM_METRICS_ENABLED: false }), { ...bare(), metricReaders: [reader] });

    metrics.getMeter('test').createCounter('hits').add(1);
    const { resourceMetrics } = await reader.collect();

    expect(trace.getTracer('x').startSpan('noop').isRecording()).toBe(false);
    expect(resourceMetrics.scopeMetrics.flatMap((scope) => scope.metrics.map((item) => item.descriptor.name))).toEqual(['hits']);
  });
});

describe('standard environment variables', () => {
  it('ignores OTEL_SDK_DISABLED unless the standard variables are enabled', () => {
    vi.stubEnv('OTEL_SDK_DISABLED', 'true');

    expect(startObservability(section({ USE_STANDARD_ENV: false }), bare()).started).toBe(true);
  });

  it('does not start when OTEL_SDK_DISABLED is honoured', () => {
    vi.stubEnv('OTEL_SDK_DISABLED', 'true');

    expect(startObservability(section({ USE_STANDARD_ENV: true }), bare()).started).toBe(false);
    expect(isObservabilityStarted()).toBe(false);
  });

  it('fills a section built in code', () => {
    vi.stubEnv('OTEL_SERVICE_NAME', 'std-name');
    vi.stubEnv('OTEL_EXPORTER_OTLP_PROTOCOL', 'http/protobuf');

    const handle = startObservability(section({ USE_STANDARD_ENV: true }), bare());

    expect(handle.config.SERVICE_NAME).toBe('std-name');
    expect(handle.config.PROTOCOL).toBe(OtlpProtocol.HttpProtobuf);
  });

  it('keeps a value set on the section', () => {
    vi.stubEnv('OTEL_SERVICE_NAME', 'std-name');

    const handle = startObservability(section({ USE_STANDARD_ENV: true, SERVICE_NAME: 'explicit' }), bare());

    expect(handle.config.SERVICE_NAME).toBe('explicit');
  });
});

describe('exporter set-up', () => {
  it('logs a failure instead of throwing', () => {
    const errors = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const config = section({ OTLP_ENDPOINT: 'https://localhost:4317', OTLP_CERTIFICATE: '/nonexistent/ca.pem' });

    const handle = startObservability(config, { instrumentations: false });

    expect(handle.started).toBe(false);
    expect(isObservabilityStarted()).toBe(false);
    expect(errors).toHaveBeenCalledWith(expect.stringContaining('OpenTelemetry SDK failed to start'), expect.any(String));
  });
});

async function retry<T>(work: () => Promise<T>, attempts = 20): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      last = error;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  throw last;
}
