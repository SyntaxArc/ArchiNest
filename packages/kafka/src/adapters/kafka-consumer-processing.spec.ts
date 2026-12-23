import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KafkaConfigSection } from '@archinest/core';
import { GroupSource } from '../internal/group-source.js';
import type { KafkaMessage } from '../ports/kafka.types.js';
import { KafkaConsumerAdapter } from './kafka-consumer.adapter.js';

const message = { topic: 'orders', partition: 0, offset: 7n, leaderEpoch: 0 } as KafkaMessage;

describe('KafkaConsumerAdapter processing events', () => {
  const events: string[] = [];
  const started = (): void => void events.push('start');
  const ended = (): void => void events.push('end');

  beforeEach(() => {
    events.length = 0;
    vi.spyOn(GroupSource.prototype, 'take').mockResolvedValue([message]);
    vi.spyOn(GroupSource.prototype, 'commit').mockResolvedValue();
    vi.spyOn(GroupSource.prototype, 'close').mockResolvedValue();
    subscribe('archinest:kafka:process:start', started);
    subscribe('archinest:kafka:process:end', ended);
  });

  afterEach(() => {
    unsubscribe('archinest:kafka:process:start', started);
    unsubscribe('archinest:kafka:process:end', ended);
    vi.restoreAllMocks();
  });

  const consumer = (autoCommit = false): KafkaConsumerAdapter => {
    const config = Object.assign(new KafkaConfigSection(), { ENABLE_AUTO_COMMIT: autoCommit });
    return new KafkaConsumerAdapter(config, { groupId: 'billing', topicList: ['orders'] });
  };

  it('ends at the commit', async () => {
    const adapter = consumer();
    await adapter.poll();
    await adapter.commit(undefined, false);
    await adapter.close();

    expect(events).toEqual(['start', 'end']);
  });

  it('ends at the next poll without a commit, and at close', async () => {
    const adapter = consumer();
    await adapter.poll();
    await adapter.poll();
    await adapter.close();

    expect(events).toEqual(['start', 'end', 'start', 'end']);
  });

  it('stays open over automatic commits until the consumer is closed', async () => {
    vi.useFakeTimers();
    const adapter = consumer(true);
    await adapter.poll();
    await vi.advanceTimersByTimeAsync(11_000);
    vi.useRealTimers();
    expect(events).toEqual(['start']);

    await adapter.close();

    expect(events).toEqual(['start', 'end']);
  });
});
