import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { InternalError, NotFoundError } from '@archinest/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ObservabilityConfigSection } from '../configs/index.js';
import { OBSERVABILITY_OPTIONS } from '../observability.tokens.js';
import { InMemoryTelemetry } from '../testing/index.js';
import { CountCalls, MeasureDuration } from './metric-decorators.js';
import { Metrics } from './metrics.js';

let telemetry: InMemoryTelemetry;

beforeEach(() => {
  telemetry = new InMemoryTelemetry();
  telemetry.start();
});

afterEach(async () => {
  await telemetry.stop();
});

async function createMetrics(config = new ObservabilityConfigSection()): Promise<Metrics> {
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
    const config = new ObservabilityConfigSection();
    config.METRICS_DURATION_BUCKETS_S = ['0.5', '2'];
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
