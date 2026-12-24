import { InternalError, KafkaConfigSection } from '@archinest/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KafkaProducerAdapter } from './kafka-producer.adapter.js';

const transaction = {
  send: vi.fn(),
  commit: vi.fn(),
  abort: vi.fn(),
  cancel: vi.fn(),
};

vi.mock('@platformatic/kafka', async (original) => ({
  ...(await original<typeof import('@platformatic/kafka')>()),
  Producer: class {
    beginTransaction = () => Promise.resolve(transaction);
    close = () => Promise.resolve();
  },
}));

function producer(): KafkaProducerAdapter {
  return new KafkaProducerAdapter('orders', Object.assign(new KafkaConfigSection(), { TRANSACTIONAL_ID: 'orders-1', ENABLE_IDEMPOTENCE: true }));
}

function refusal(apiId: string): Error {
  return Object.assign(new Error(apiId), { apiId });
}

describe('KafkaProducerAdapter transactions', () => {
  beforeEach(() => {
    for (const call of Object.values(transaction)) call.mockReset().mockResolvedValue({ offsets: [] });
  });

  it.each(['commitTransaction', 'abortTransaction'] as const)('ends an empty transaction locally on %s', async (operation) => {
    const adapter = producer();
    await adapter.beginTransaction();
    await adapter[operation]();

    expect(transaction.cancel).toHaveBeenCalledOnce();
    expect(transaction.commit).not.toHaveBeenCalled();
    expect(transaction.abort).not.toHaveBeenCalled();
  });

  it('commits a transaction that sent a message, and starts the next one as empty', async () => {
    const adapter = producer();
    await adapter.beginTransaction();
    await adapter.produce('first');
    await adapter.commitTransaction();
    expect(transaction.commit).toHaveBeenCalledOnce();

    await adapter.beginTransaction();
    await adapter.commitTransaction();
    expect(transaction.commit).toHaveBeenCalledOnce();
    expect(transaction.cancel).toHaveBeenCalledOnce();
  });

  it('aborts quietly when the broker never registered the failed messages', async () => {
    transaction.send.mockRejectedValue(new Error('no metadata'));
    transaction.abort.mockRejectedValue(refusal('INVALID_TXN_STATE'));
    const adapter = producer();
    await adapter.beginTransaction();
    await adapter.produce('lost');
    await adapter.abortTransaction();

    expect(transaction.cancel).toHaveBeenCalledOnce();
  });

  it('reports other refusals of an abort and of a commit', async () => {
    transaction.abort.mockRejectedValue(refusal('PRODUCER_FENCED'));
    transaction.commit.mockRejectedValue(refusal('INVALID_TXN_STATE'));
    const adapter = producer();
    await adapter.beginTransaction();
    await adapter.produce('message');

    await expect(adapter.commitTransaction()).rejects.toThrow();
    await expect(adapter.abortTransaction()).rejects.toThrow();
    expect(transaction.cancel).not.toHaveBeenCalled();
  });

  it('refuses to commit after a failed send and leaves the transaction open for abort', async () => {
    transaction.send.mockRejectedValueOnce(new Error('broker refused'));
    const adapter = producer();
    await adapter.beginTransaction();
    await adapter.produce('lost');
    await adapter.produce('kept');

    await expect(adapter.commitTransaction()).rejects.toThrow(InternalError);
    await expect(adapter.commitTransaction()).rejects.toThrow(InternalError);
    expect(transaction.commit).not.toHaveBeenCalled();

    await adapter.abortTransaction();
    expect(transaction.abort).toHaveBeenCalledOnce();

    await adapter.beginTransaction();
    await adapter.produce('next');
    await adapter.commitTransaction();
    expect(transaction.commit).toHaveBeenCalledOnce();
  });
});
