import { Logger } from '@nestjs/common';
import { metrics } from '@opentelemetry/api';
import type { MeterProvider } from '@opentelemetry/api';
import { InternalError, NotFoundError } from '@archinest/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InMemoryTelemetry } from '../testing/index.js';
import { countCalls, measureDuration } from './metric-decorators.js';

let telemetry: InMemoryTelemetry;

beforeEach(() => {
  telemetry = new InMemoryTelemetry({ METRICS_DURATION_BUCKETS_S: [0.5, 2] });
  telemetry.start();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await telemetry.stop();
});

async function boundaries(name: string): Promise<number[]> {
  const point = (await telemetry.metric(name))?.dataPoints[0]?.value as { buckets: { boundaries: number[] } };
  return point.buckets.boundaries;
}

describe('plain function metrics', () => {
  it('times a function with the configured buckets', () => {
    const work = measureDuration(function work(): number {
      return 1;
    });

    expect(work()).toBe(1);

    return expect(boundaries('work.duration')).resolves.toEqual([0.5, 2]);
  });

  it('records milliseconds with matching buckets when asked to', async () => {
    const wait = measureDuration(async () => new Promise((resolve) => setTimeout(resolve, 20)), { name: 'wait', unit: 'ms' });

    await wait();

    const metric = await telemetry.metric('wait');
    expect(metric?.descriptor.unit).toBe('ms');
    const point = metric?.dataPoints[0]?.value as { sum: number };
    expect(point.sum).toBeGreaterThan(10);
    await expect(boundaries('wait')).resolves.toEqual([500, 2000]);
  });

  it('counts an aborted call as cancelled', async () => {
    const call = countCalls(async (signal: AbortSignal): Promise<void> => signal.throwIfAborted(), { name: 'calls' });

    await expect(call(AbortSignal.abort())).rejects.toThrow();

    expect((await telemetry.metric('calls'))?.dataPoints[0]?.attributes).toEqual({ status: 'cancelled', 'error.type': 'AbortError' });
  });
});

async function attributes(name: string): Promise<unknown[] | undefined> {
  return (await telemetry.metric(name))?.dataPoints.map((point) => point.attributes);
}

describe('plain function metric outcomes', () => {
  const outcomes: [string, () => Error, Record<string, string>][] = [
    ['a plain failure', () => new TypeError('x'), { status: 'error', 'error.type': 'TypeError' }],
    ['a handled client error', () => new NotFoundError(), { status: 'ok' }],
    ['a server error', () => new InternalError(), { status: 'error', 'error.type': 'INTERNAL_ERROR' }],
    ['an abort', () => Object.assign(new Error('stop'), { name: 'AbortError' }), { status: 'cancelled', 'error.type': 'AbortError' }],
  ];

  it.each(outcomes)('labels %s thrown synchronously', async (_name, create, outcome) => {
    const error = create();
    const call = countCalls(
      measureDuration((): void => {
        throw error;
      }, { name: 'sync.duration' }),
      { name: 'sync.calls' },
    );

    expect(() => call()).toThrow(error);

    await expect(attributes('sync.calls')).resolves.toEqual([outcome]);
    await expect(attributes('sync.duration')).resolves.toEqual([outcome]);
  });

  it.each(outcomes)('labels %s rejected asynchronously', async (_name, create, outcome) => {
    const error = create();
    const call = countCalls(
      measureDuration(() => Promise.reject(error), { name: 'async.duration' }),
      { name: 'async.calls' },
    );

    await expect(call()).rejects.toBe(error);

    await expect(attributes('async.calls')).resolves.toEqual([outcome]);
    await expect(attributes('async.duration')).resolves.toEqual([outcome]);
  });

  it('names metrics after the function in lower case by default', async () => {
    const call = countCalls(
      measureDuration(function loadUsers(): number {
        return 2;
      }),
    );

    expect(call()).toBe(2);

    await expect(attributes('loadusers.calls')).resolves.toEqual([{ status: 'ok' }]);
    await expect(attributes('loadusers.duration')).resolves.toEqual([{ status: 'ok' }]);
  });

  it('records functions wrapped before the SDK started', async () => {
    await telemetry.stop();
    const call = countCalls(() => 1, { name: 'early.calls' });
    call();
    telemetry = new InMemoryTelemetry();
    telemetry.start();

    call();

    expect((await telemetry.metric('early.calls'))?.dataPoints[0]?.value).toBe(1);
  });

  it('never lets a recording failure change what the function does', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const broken = (): never => {
      throw new Error('exporter broke');
    };
    const instrument = { add: broken, record: broken };
    vi.spyOn(metrics, 'getMeterProvider').mockReturnValue({
      getMeter: () => ({ createCounter: () => instrument, createHistogram: () => instrument }),
    } as unknown as MeterProvider);
    const own = new TypeError('own failure');

    expect(countCalls(() => 'value')()).toBe('value');
    await expect(measureDuration(async () => 'later')()).resolves.toBe('later');
    expect(() =>
      countCalls((): void => {
        throw own;
      })(),
    ).toThrow(own);
    await expect(measureDuration(() => Promise.reject(own))()).rejects.toBe(own);

    expect(warn).toHaveBeenCalledTimes(4);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^Failed to record metric: exporter broke/));
  });
});

describe('system metrics', () => {
  it('reports process and host metrics when they are on', async () => {
    await telemetry.stop();
    telemetry = new InMemoryTelemetry({ SYSTEM_METRICS_ENABLED: true });
    telemetry.start();

    const names = (await telemetry.collectMetrics()).map((metric) => metric.descriptor.name);

    expect(names).toEqual(
      expect.arrayContaining(['process.cpu.time', 'process.memory.usage', 'process.uptime', 'system.cpu.time', 'system.memory.usage']),
    );
  });
});
