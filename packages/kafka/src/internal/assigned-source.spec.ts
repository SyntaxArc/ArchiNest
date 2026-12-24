import { KafkaConfigSection, NotFoundError } from '@archinest/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AssignedSource } from './assigned-source.js';

const broker = vi.hoisted(() => ({ fetched: [] as bigint[], committed: -1n, firstFetchFails: false }));

vi.mock('@platformatic/kafka', async (original) => {
  class Consumer {
    readonly topics = { trackAll: () => undefined };
    metadata = () => Promise.resolve({ topics: new Map([['orders', { id: 'id', partitions: [{ leader: 1 }] }]]) });
    listCommittedOffsets = () => Promise.resolve(new Map([['orders', [broker.committed]]]));
    listOffsets = ({ timestamp }: { timestamp: bigint }) =>
      Promise.resolve(new Map([['orders', [timestamp === -1n ? 90n : 10n]]]));
    fetch = (request: { topics: { partitions: { fetchOffset: bigint }[] }[] }) => {
      broker.fetched.push(request.topics[0]?.partitions[0]?.fetchOffset ?? 0n);
      if (!broker.firstFetchFails || broker.fetched.length > 1) return Promise.resolve({ responses: [] });
      return Promise.reject(Object.assign(new Error('out of range'), { apiId: 'OFFSET_OUT_OF_RANGE' }));
    };
    close = () => Promise.resolve();
  }
  return { ...(await original<typeof import('@platformatic/kafka')>()), Consumer };
});

function source(reset: 'earliest' | 'latest' | 'none', offset?: bigint): AssignedSource {
  const config = Object.assign(new KafkaConfigSection(), { AUTO_OFFSET_RESET: reset });
  return new AssignedSource(config, 'billing', [{ topic: 'orders', partition: 0, offset }]);
}

describe('AssignedSource positions', () => {
  beforeEach(() => {
    Object.assign(broker, { fetched: [], committed: -1n, firstFetchFails: false });
  });

  it('starts at the given offset instead of the committed one', async () => {
    broker.committed = 40n;
    await source('earliest', 7n).take(1, 0);
    expect(broker.fetched).toEqual([7n]);
  });

  it.each([
    ['earliest', 10n],
    ['latest', 90n],
  ] as const)('applies the %s reset policy when the offset is out of range', async (reset, expected) => {
    broker.committed = 5n;
    broker.firstFetchFails = true;
    const assigned = source(reset);
    await assigned.take(1, 0);
    await assigned.take(1, 0);
    expect(broker.fetched).toEqual([5n, expected]);
  });

  it('raises without a committed offset when the reset policy is none', async () => {
    await expect(source('none').take(1, 0)).rejects.toThrow(NotFoundError);
    expect(broker.fetched).toEqual([]);
  });
});
