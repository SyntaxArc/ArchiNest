import { EventEmitter } from 'node:events';
import { KafkaConfigSection } from '@archinest/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KafkaConsumerAdapter } from './kafka-consumer.adapter.js';

const broker = vi.hoisted(() => ({ consumers: [] as unknown[] }));

interface FakeConsumer extends EventEmitter {
  readonly stream: EventEmitter;
  readonly joins: number;
  readonly leaves: number;
  readonly committed: { offsets: { topic: string; partition: number; offset: bigint }[] }[];
}

vi.mock('@platformatic/kafka', async (original) => {
  const { EventEmitter: Emitter } = await import('node:events');
  class Consumer extends Emitter {
    readonly stream = Object.assign(new Emitter(), {
      pause: () => undefined,
      resume: () => undefined,
      read: () => null,
      close: () => Promise.resolve(),
    });
    readonly committed: unknown[] = [];
    joins = 0;
    leaves = 0;
    readonly assignments = [];

    constructor() {
      super();
      broker.consumers.push(this);
    }

    consume = () => {
      this.joins += 1;
      return Promise.resolve(this.stream);
    };
    leaveGroup = (_force: boolean, callback: (error: null) => void) => {
      this.leaves += 1;
      callback(null);
    };
    commit = (request: unknown) => Promise.resolve(void this.committed.push(request));
    close = () => Promise.resolve();
  }
  return { ...(await original<typeof import('@platformatic/kafka')>()), Consumer };
});

function record(partition: number, offset: bigint): object {
  return { topic: 'orders', partition, offset, leaderEpoch: 0, headers: new Map(), timestamp: 0n };
}

async function consumer(): Promise<{ adapter: KafkaConsumerAdapter; fake: FakeConsumer }> {
  const adapter = new KafkaConsumerAdapter({ groupId: 'billing', topicList: ['orders'] }, new KafkaConfigSection());
  await adapter.poll(0);
  return { adapter, fake: broker.consumers.at(-1) as FakeConsumer };
}

const assigned = (...partitions: number[]): object => ({ assignments: [{ topic: 'orders', partitions }] });

describe('KafkaConsumerAdapter rebalance', () => {
  beforeEach(() => {
    broker.consumers.length = 0;
  });

  it.each(['consumer:group:rebalance', 'consumer:group:join'])('drops the queued messages at %s', async (event) => {
    const { adapter, fake } = await consumer();
    fake.stream.emit('data', record(0, 1n));
    fake.emit(event, assigned(1));

    expect(await adapter.poll(0)).toBeUndefined();
    await adapter.close();
  });

  it('does not commit the offsets of partitions that were taken away', async () => {
    const { adapter, fake } = await consumer();
    fake.stream.emit('data', record(0, 4n));
    fake.stream.emit('data', record(1, 9n));
    expect(await adapter.batchConsume(2, 0)).toHaveLength(2);

    fake.emit('consumer:group:rebalance');
    fake.emit('consumer:group:join', assigned(1));
    await adapter.commit(undefined, false);

    expect(fake.committed).toEqual([{ offsets: [{ topic: 'orders', partition: 1, offset: 10n, leaderEpoch: 0 }] }]);
    await adapter.close();
  });

  it('leaves the group after the maximum poll interval and joins again on the next poll', async () => {
    vi.useFakeTimers();
    try {
      const { adapter, fake } = await consumer();
      fake.stream.emit('data', record(0, 4n));
      expect(await adapter.batchConsume(1, 0)).toHaveLength(1);

      await vi.advanceTimersByTimeAsync(299_999);
      expect(fake.leaves).toBe(0);
      await vi.advanceTimersByTimeAsync(1);
      expect(fake.leaves).toBe(1);

      await adapter.commit(undefined, false);
      expect(fake.committed).toEqual([]);
      await adapter.poll(0);
      expect(fake.joins).toBe(2);
      await adapter.close();
    } finally {
      vi.useRealTimers();
    }
  });
});
