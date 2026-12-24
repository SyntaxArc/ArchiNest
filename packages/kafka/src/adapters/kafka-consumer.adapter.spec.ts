import { describe, expect, it } from 'vitest';
import { InvalidArgumentError, KafkaConfigSection } from '@archinest/core';
import { KafkaConsumerAdapter } from './kafka-consumer.adapter.js';

describe('KafkaConsumerAdapter construction', () => {
  it.each([
    ['neither topics nor partitions', {}],
    ['both', { topicList: ['a'], partitionList: [{ topic: 'a', partition: 0 }] }],
    ['a topic pattern', { topicList: ['^('] }],
  ])('rejects %s', (_name, options) => {
    expect(() => new KafkaConsumerAdapter({ groupId: 'g', ...options }, new KafkaConfigSection())).toThrow(InvalidArgumentError);
  });

  it('refuses to poll once closed', async () => {
    const consumer = new KafkaConsumerAdapter({ groupId: 'g', topicList: ['a'] }, new KafkaConfigSection());
    await consumer.close();
    await expect(consumer.poll()).rejects.toThrow(InvalidArgumentError);
  });
});
