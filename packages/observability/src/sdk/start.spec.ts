import { metrics, trace } from '@opentelemetry/api';
import { afterEach, describe, expect, it } from 'vitest';
import { LogsExporter, MetricsExporter, ObservabilityConfigSection, OtlpProtocol } from '../configs/index.js';
import { ObservabilityStartError } from '../errors/observability.errors.js';
import { InMemoryTelemetry } from '../testing/index.js';
import {
  flushObservability,
  getObservability,
  isObservabilityStarted,
  shutdownObservability,
  startObservability,
} from './start.js';

afterEach(async () => {
  await shutdownObservability();
});

describe('startObservability', () => {
  it('does nothing while the master switch is off', () => {
    const handle = startObservability(new ObservabilityConfigSection());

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
    const second = startObservability(new ObservabilityConfigSection());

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
    const config = Object.assign(new ObservabilityConfigSection(), {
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
    const config = Object.assign(new ObservabilityConfigSection(), {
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
    const config = Object.assign(new ObservabilityConfigSection(), {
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

  it('wraps start failures in ObservabilityStartError with the cause', () => {
    const config = Object.assign(new ObservabilityConfigSection(), {
      IS_ENABLED: true,
      OTLP_ENDPOINT: 'not a url',
      PROTOCOL: OtlpProtocol.HttpJson,
      INSTRUMENTATIONS: [],
      RESOURCE_DETECTORS: [],
    });

    try {
      startObservability(config);
      expect.unreachable('start should have failed');
    } catch (error) {
      expect(error).toBeInstanceOf(ObservabilityStartError);
      expect((error as ObservabilityStartError).code).toBe('OBSERVABILITY_START_FAILED');
      expect((error as ObservabilityStartError).cause).toBeInstanceOf(Error);
      expect((error as ObservabilityStartError).httpStatus).toBe(500);
    }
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
