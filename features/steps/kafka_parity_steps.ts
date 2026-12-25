import assert from 'node:assert/strict';
import type { KafkaConsumerAdapter } from '@archinest/kafka';
import { Then, When } from '@cucumber/cucumber';
import type { ScenarioContext } from '../scenario_context.js';
import { consumeUntil, createConsumer } from './kafka_support.js';

When('I subscribe to the pattern {string} with group {string}', async function (this: ScenarioContext, pattern: string, group: string) {
  const consumer = createConsumer(this, { groupId: group, topicList: [pattern] });
  await consumer.subscribe([pattern]);
  this.store('kafka_pattern_consumer', consumer);
});

Then('the pattern consumer should receive message {string}', async function (this: ScenarioContext, expected: string) {
  const [message] = await consumeUntil(this.require<KafkaConsumerAdapter>('kafka_pattern_consumer'), 1);
  assert.equal(message?.value?.toString(), expected);
});

Then(
  'a consumer assigned to topic {string} at offset {int} should first receive {string}',
  async function (this: ScenarioContext, topic: string, offset: number, expected: string) {
    const partitionList = [{ topic, partition: 0, offset: BigInt(offset) }];
    const consumer = createConsumer(this, { groupId: 'test-group-offset', partitionList });
    const [message] = await consumeUntil(consumer, 1);
    assert.equal(message?.value?.toString(), expected);
  },
);
