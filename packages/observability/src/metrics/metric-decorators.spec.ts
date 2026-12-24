import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { InMemoryTelemetry } from '../testing/index.js';
import { countCalls, measureDuration } from './metric-decorators.js';

let telemetry: InMemoryTelemetry;

beforeEach(() => {
  telemetry = new InMemoryTelemetry({ METRICS_DURATION_BUCKETS_S: [0.5, 2] });
  telemetry.start();
});

afterEach(async () => {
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
