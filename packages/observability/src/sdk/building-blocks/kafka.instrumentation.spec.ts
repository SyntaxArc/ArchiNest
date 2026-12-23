import { channel, tracingChannel } from 'node:diagnostics_channel';
import { SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startInMemoryTelemetry } from '../../testing/in-memory-telemetry.js';
import type { InMemoryTelemetry } from '../../testing/in-memory-telemetry.js';
import { KafkaInstrumentation } from './kafka.instrumentation.js';

const sends = tracingChannel<object, object>('plt:kafka:producer:sends');
const processStart = channel('archinest:kafka:process:start');
const processEnd = channel('archinest:kafka:process:end');

interface Sent {
  topic: string;
  headers?: Map<Buffer, Buffer>;
}

function send(messages: Sent[], failure?: Error): Sent[] {
  const event = { client: {}, options: { messages }, result: undefined, error: undefined };
  sends.traceCallback(
    (done: (error: Error | null) => void) => done(failure ?? null),
    0,
    event,
    undefined,
    () => undefined,
  );
  return event.options.messages;
}

const received = (headers: Map<Buffer, Buffer> | undefined, offset: bigint) => ({
  topic: 'orders',
  partition: 0,
  offset,
  headers: new Map([...(headers ?? [])].map(([name, value]) => [name.toString(), value])),
});

describe('KafkaInstrumentation', () => {
  let telemetry: InMemoryTelemetry;

  beforeEach(() => {
    telemetry = startInMemoryTelemetry({}, { instrumentations: [new KafkaInstrumentation()] });
  });

  afterEach(() => telemetry.stop());

  it('creates a producer span and puts its context in the headers of a copy', () => {
    const original: Sent[] = [{ topic: 'orders' }];

    const [written] = send(original);

    const span = telemetry.spanNamed('orders send');
    expect(span?.kind).toBe(SpanKind.PRODUCER);
    expect(span?.attributes).toMatchObject({ 'messaging.system': 'kafka', 'messaging.destination.name': 'orders' });
    const headers = [...(written?.headers ?? [])].map(([name, value]) => [name.toString(), value.toString()]);
    expect(headers).toContainEqual(['traceparent', expect.stringContaining(span?.spanContext().traceId ?? 'missing')]);
    expect(original[0]?.headers).toBeUndefined();
  });

  it('marks a failed send', () => {
    send([{ topic: 'orders' }], new TypeError('lost'));

    const span = telemetry.spanNamed('orders send');
    expect(span?.status.code).toBe(SpanStatusCode.ERROR);
    expect(span?.attributes['error.type']).toBe('TypeError');
  });

  it('links the processing span of a batch to every producer and ends it when told', () => {
    const [first] = send([{ topic: 'orders' }]);
    const [second] = send([{ topic: 'orders' }]);
    const batch = { groupId: 'billing', messages: [received(first?.headers, 1n), received(second?.headers, 2n)] };

    processStart.publish(batch);
    expect(telemetry.spanNamed('orders process')).toBeUndefined();
    expect(trace.getActiveSpan()).toBeUndefined();
    processEnd.publish(batch);

    const span = telemetry.spanNamed('orders process');
    expect(span?.kind).toBe(SpanKind.CONSUMER);
    expect(span?.links).toHaveLength(2);
    expect(span?.attributes).toMatchObject({
      'messaging.consumer.group.name': 'billing',
      'messaging.batch.message_count': 2,
    });
  });

  it('stops listening when disabled', async () => {
    await telemetry.stop();

    const [written] = send([{ topic: 'orders' }]);

    expect(written?.headers).toBeUndefined();
    expect(processStart.hasSubscribers).toBe(false);
  });
});
