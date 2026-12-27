import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { InternalError, NotFoundError, OtelConfigSection } from '@archinest/core';
import { metrics as metricsApi } from '@opentelemetry/api';
import type { MeterProvider } from '@opentelemetry/api';
import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OBSERVABILITY_OPTIONS } from '../nest/observability.tokens.js';
import { InMemoryTelemetry } from '../testing/index.js';
import { CountCalls, MeasureDuration } from './metric-decorators.js';
import { Metrics } from './metrics.js';

let telemetry: InMemoryTelemetry;

beforeEach(() => {
  telemetry = new InMemoryTelemetry();
  telemetry.start();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await telemetry.stop();
});

async function restart(): Promise<void> {
  await telemetry.stop();
  telemetry = new InMemoryTelemetry();
  telemetry.start();
}

function breakRecording(): string[] {
  const warnings: string[] = [];
  vi.spyOn(Logger.prototype, 'warn').mockImplementation((message: unknown) => void warnings.push(String(message)));
  const broken = (): never => {
    throw new Error('exporter broke');
  };
  const instrument = { add: broken, record: broken };
  vi.spyOn(metricsApi, 'getMeterProvider').mockReturnValue({
    getMeter: () => ({ createCounter: () => instrument, createHistogram: () => instrument }),
  } as unknown as MeterProvider);
  return warnings;
}

function abortError(): Error {
  return Object.assign(new Error('stop'), { name: 'AbortError' });
}

const OUTCOMES: [string, () => Error, Record<string, string>][] = [
  ['a plain failure', () => new TypeError('x'), { status: 'error', 'error.type': 'TypeError' }],
  ['a handled client error', () => new NotFoundError(), { status: 'ok' }],
  ['a server error', () => new InternalError(), { status: 'error', 'error.type': 'INTERNAL_ERROR' }],
  ['an abort', abortError, { status: 'cancelled', 'error.type': 'AbortError' }],
];

async function createMetrics(config = new OtelConfigSection()): Promise<Metrics> {
  const moduleRef = await Test.createTestingModule({
    providers: [Metrics, { provide: OBSERVABILITY_OPTIONS, useValue: { config } }],
  }).compile();
  return moduleRef.get(Metrics);
}

describe('Metrics', () => {
  it('counts with attributes, defaulting to one', async () => {
    const counter = (await createMetrics()).counter('jobs.done', { description: 'finished jobs' });

    counter.add(1, { queue: 'a' });
    counter.add(4, { queue: 'a' });
    counter.add(undefined, { queue: 'b' });

    const metric = await telemetry.metric('jobs.done');
    expect(metric?.descriptor.description).toBe('finished jobs');
    const byQueue = Object.fromEntries(metric!.dataPoints.map((point) => [point.attributes['queue'], point.value]));
    expect(byQueue).toEqual({ a: 5, b: 1 });
  });

  it('reuses instruments by name', async () => {
    const metrics = await createMetrics();

    expect(metrics.counter('same')).toBe(metrics.counter('same'));
    expect(metrics.histogram('h')).toBe(metrics.histogram('h'));
  });

  it('tracks up-down counters', async () => {
    const inflight = (await createMetrics()).upDownCounter('inflight');

    inflight.increment();
    inflight.increment();
    inflight.decrement();
    inflight.add(5);

    expect((await telemetry.metric('inflight'))?.dataPoints[0]?.value).toBe(6);
  });

  it('keeps the last value of a gauge', async () => {
    const gauge = (await createMetrics()).gauge('queue.depth');

    gauge.set(3);
    gauge.set(9);

    expect((await telemetry.metric('queue.depth'))?.dataPoints[0]?.value).toBe(9);
  });

  it('reports observable gauges from a callback', async () => {
    const metrics = await createMetrics();
    metrics.observableGauge('pool.size', () => [{ value: 4, attributes: { pool: 'a' } }, { value: 2, attributes: { pool: 'b' } }]);
    metrics.observableGauge('uptime', () => 12);

    const pool = await telemetry.metric('pool.size');
    expect(pool?.dataPoints.map((point) => point.value).sort()).toEqual([2, 4]);
    expect((await telemetry.metric('uptime'))?.dataPoints[0]?.value).toBe(12);
  });

  it('records durations in seconds using the configured buckets for second histograms', async () => {
    const config = new OtelConfigSection();
    config.METRICS_DURATION_BUCKETS_S = [0.5, 2];
    const histogram = (await createMetrics(config)).histogram('job.duration', { unit: 's' });

    histogram.record(0.2);
    histogram.record(1);
    histogram.record(3);

    const point = (await telemetry.metric('job.duration'))?.dataPoints[0]?.value as { buckets: { boundaries: number[]; counts: number[] }; count: number };
    expect(point.buckets.boundaries).toEqual([0.5, 2]);
    expect(point.buckets.counts).toEqual([1, 1, 1]);
    expect(point.count).toBe(3);
  });

  it('lets a histogram override its buckets', async () => {
    const histogram = (await createMetrics()).histogram('sizes', { unit: 'By', buckets: [10, 100] });

    histogram.record(50);

    const point = (await telemetry.metric('sizes'))?.dataPoints[0]?.value as { buckets: { boundaries: number[] } };
    expect(point.buckets.boundaries).toEqual([10, 100]);
  });

  it('times successful and failing work with measure()', async () => {
    const histogram = (await createMetrics()).histogram('work.duration', { unit: 's' });

    await expect(histogram.measure(async () => 'done', { kind: 'a' })).resolves.toBe('done');
    await expect(histogram.measure(() => Promise.reject(new TypeError('x')))).rejects.toThrow('x');

    const points = (await telemetry.metric('work.duration'))?.dataPoints ?? [];
    expect(points.map((point) => point.attributes)).toEqual(
      expect.arrayContaining([
        { kind: 'a', status: 'ok' },
        { status: 'error', 'error.type': 'TypeError' },
      ]),
    );
  });

  it('records instruments obtained before the SDK started', async () => {
    await telemetry.stop();
    const metrics = await createMetrics();
    const counter = metrics.counter('early.counter');
    const histogram = metrics.histogram('early.histogram');
    const gauge = metrics.gauge('early.gauge');
    const inflight = metrics.upDownCounter('early.updown');
    telemetry = new InMemoryTelemetry();
    telemetry.start();

    counter.add(2);
    histogram.record(3);
    gauge.set(4);
    inflight.add(5);

    expect((await telemetry.metric('early.counter'))?.dataPoints[0]?.value).toBe(2);
    expect((await telemetry.metric('early.histogram'))?.dataPoints[0]?.value).toMatchObject({ count: 1, sum: 3 });
    expect((await telemetry.metric('early.gauge'))?.dataPoints[0]?.value).toBe(4);
    expect((await telemetry.metric('early.updown'))?.dataPoints[0]?.value).toBe(5);
  });

  it('moves the same wrappers to the new SDK after a restart', async () => {
    const metrics = await createMetrics();
    const counter = metrics.counter('moved.counter');
    const histogram = metrics.histogram('moved.histogram');
    const gauge = metrics.gauge('moved.gauge');
    const inflight = metrics.upDownCounter('moved.updown');
    counter.add(10);
    histogram.record(10);
    gauge.set(10);
    inflight.add(10);

    await restart();
    counter.add(1);
    histogram.record(2);
    gauge.set(3);
    inflight.add(4);

    expect((await telemetry.metric('moved.counter'))?.dataPoints[0]?.value).toBe(1);
    expect((await telemetry.metric('moved.histogram'))?.dataPoints[0]?.value).toMatchObject({ count: 1, sum: 2 });
    expect((await telemetry.metric('moved.gauge'))?.dataPoints[0]?.value).toBe(3);
    expect((await telemetry.metric('moved.updown'))?.dataPoints[0]?.value).toBe(4);
  });

  it('returns the same wrapper for the same kind and name only', async () => {
    const metrics = await createMetrics();

    expect(metrics.gauge('shared')).toBe(metrics.gauge('shared'));
    expect(metrics.upDownCounter('shared')).toBe(metrics.upDownCounter('shared'));
    expect(metrics.counter('shared')).toBe(metrics.counter('shared'));
    expect(metrics.counter('shared')).not.toBe(metrics.upDownCounter('shared'));
    expect(metrics.counter('shared')).not.toBe(metrics.counter('other'));
  });

  it.each(OUTCOMES)('labels %s in measure() and rethrows it', async (_name, create, outcome) => {
    const histogram = (await createMetrics()).histogram('outcome.duration', { unit: 's' });
    const error = create();

    await expect(histogram.measure(() => Promise.reject(error), { kind: 'a' })).rejects.toBe(error);

    const points = (await telemetry.metric('outcome.duration'))?.dataPoints ?? [];
    expect(points.map((point) => point.attributes)).toEqual([{ kind: 'a', ...outcome }]);
  });

  it('exposes a manual timer', async () => {
    const histogram = (await createMetrics()).histogram('timer', { unit: 's' });

    const seconds = histogram.startTimer({ op: 'x' })({ extra: 1 });

    expect(seconds).toBeGreaterThanOrEqual(0);
    expect((await telemetry.metric('timer'))?.dataPoints[0]?.attributes).toEqual({ op: 'x', extra: 1 });
  });
});

describe('metric decorators', () => {
  class PaymentLogic {
    @MeasureDuration({ attributes: { layer: 'logic' } })
    @CountCalls({ attributes: { layer: 'logic' } })
    async charge(outcome: 'ok' | 'client' | 'server'): Promise<string> {
      await Promise.resolve();
      if (outcome === 'client') throw new NotFoundError();
      if (outcome === 'server') throw new InternalError();
      return 'charged';
    }

    @CountCalls({ name: 'custom.counter', description: 'custom' })
    sync(fail: boolean): string {
      if (fail) throw new Error('sync failure');
      return 'fine';
    }
  }

  it('counts calls by status and times them with default names', async () => {
    const logic = new PaymentLogic();

    await logic.charge('ok');
    await expect(logic.charge('client')).rejects.toThrow(NotFoundError);
    await expect(logic.charge('server')).rejects.toThrow(InternalError);

    const calls = await telemetry.metric('paymentlogic.charge.calls');
    const byStatus = calls!.dataPoints.map((point) => ({ ...point.attributes, value: point.value }));
    expect(byStatus).toEqual(
      expect.arrayContaining([
        { layer: 'logic', status: 'ok', value: 2 },
        { layer: 'logic', status: 'error', 'error.type': 'INTERNAL_ERROR', value: 1 },
      ]),
    );
    const duration = await telemetry.metric('paymentlogic.charge.duration');
    expect(duration?.descriptor.unit).toBe('s');
    expect(duration!.dataPoints.reduce((sum, point) => sum + (point.value as { count: number }).count, 0)).toBe(3);
  });

  it('handles sync methods and custom names', async () => {
    const logic = new PaymentLogic();

    expect(logic.sync(false)).toBe('fine');
    expect(() => logic.sync(true)).toThrow('sync failure');

    const calls = await telemetry.metric('custom.counter');
    expect(calls?.descriptor.description).toBe('custom');
    expect(calls!.dataPoints.map((point) => point.attributes)).toEqual(
      expect.arrayContaining([{ status: 'ok' }, { status: 'error', 'error.type': 'Error' }]),
    );
  });

  it('records from a class decorated before the SDK started', async () => {
    await telemetry.stop();
    class EarlyLogic {
      @MeasureDuration()
      @CountCalls()
      run(): string {
        return 'ran';
      }
    }
    const logic = new EarlyLogic();
    expect(logic.run()).toBe('ran');
    telemetry = new InMemoryTelemetry();
    telemetry.start();

    logic.run();

    expect((await telemetry.metric('earlylogic.run.calls'))?.dataPoints[0]?.value).toBe(1);
    expect((await telemetry.metric('earlylogic.run.duration'))?.dataPoints[0]?.value).toMatchObject({ count: 1 });
  });

  it.each(OUTCOMES)('labels %s thrown synchronously', async (_name, create, outcome) => {
    const error = create();
    class SyncLogic {
      @MeasureDuration()
      @CountCalls()
      run(): void {
        throw error;
      }
    }

    expect(() => new SyncLogic().run()).toThrow(error);

    for (const name of ['synclogic.run.calls', 'synclogic.run.duration']) {
      expect((await telemetry.metric(name))?.dataPoints.map((point) => point.attributes)).toEqual([outcome]);
    }
  });

  it.each(OUTCOMES)('labels %s rejected asynchronously', async (_name, create, outcome) => {
    const error = create();
    class AsyncLogic {
      @MeasureDuration()
      @CountCalls()
      async run(): Promise<void> {
        await Promise.resolve();
        throw error;
      }
    }

    await expect(new AsyncLogic().run()).rejects.toBe(error);

    for (const name of ['asynclogic.run.calls', 'asynclogic.run.duration']) {
      expect((await telemetry.metric(name))?.dataPoints.map((point) => point.attributes)).toEqual([outcome]);
    }
  });

  it('keeps results intact when recording fails', async () => {
    const logic = new PaymentLogic();
    const warnings = breakRecording();

    expect(logic.sync(false)).toBe('fine');
    await expect(logic.charge('ok')).resolves.toBe('charged');

    expect(warnings).toHaveLength(3);
    expect(warnings.every((warning) => warning.startsWith('Failed to record metric: exporter broke'))).toBe(true);
  });

  it('keeps the original error when recording fails', async () => {
    const logic = new PaymentLogic();
    const warnings = breakRecording();

    expect(() => logic.sync(true)).toThrow('sync failure');
    await expect(logic.charge('server')).rejects.toThrow(InternalError);

    expect(warnings).toHaveLength(3);
    expect(warnings[0]).toMatch(/^Failed to record metric: exporter broke/);
  });

  it('keeps recording after the SDK restarts', async () => {
    const logic = new PaymentLogic();
    await logic.charge('ok');
    await telemetry.stop();
    const restarted = new InMemoryTelemetry();
    restarted.start();
    telemetry = restarted;

    await logic.charge('ok');

    expect((await restarted.metric('paymentlogic.charge.calls'))?.dataPoints[0]?.value).toBe(1);
  });
});
