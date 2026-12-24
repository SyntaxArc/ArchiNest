import { metrics, trace } from '@opentelemetry/api';
import { afterEach, describe, expect, it } from 'vitest';
import { InMemoryTelemetry } from '../testing/index.js';

let telemetry: InMemoryTelemetry;

afterEach(async () => {
  await telemetry.stop();
});

describe('limits of the started SDK', () => {
  it('applies the span limits and the metric cardinality limit', async () => {
    telemetry = new InMemoryTelemetry({ SPAN_ATTRIBUTE_COUNT_LIMIT: 1, METRICS_CARDINALITY_LIMIT: 2 });
    telemetry.start();

    trace.getTracer('spec').startSpan('limited', { attributes: { a: 1, b: 2 } }).end();
    const counter = metrics.getMeter('spec').createCounter('users');
    for (const user of ['a', 'b', 'c', 'd']) counter.add(1, { user });

    expect(Object.keys(telemetry.spanNamed('limited')?.attributes ?? {})).toHaveLength(1);
    const points = (await telemetry.metric('users'))?.dataPoints ?? [];
    expect(points.length).toBeLessThanOrEqual(2);
    expect(points.some((point) => point.attributes['otel.metric.overflow'] === true)).toBe(true);
  });
});
