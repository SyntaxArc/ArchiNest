import assert from 'node:assert/strict';
import type { KafkaConfigSection } from '@archinest/core';
import type { KafkaMessage, KafkaProducerAdapter, KafkaTopicPartition, KafkaTopicPartitionOffset } from '@archinest/kafka';
import { Then, When } from '@cucumber/cucumber';
import type { ScenarioContext } from '../scenario_context.js';
import { eventually } from '../test_helpers.js';
import {
  consumeUntil,
  createConsumer,
  createProducer,
  kafkaConfig,
  producerFor,
  record,
} from './kafka_support.js';

async function firstMessage(world: ScenarioContext, topic: string, groupId: string, config?: KafkaConfigSection): Promise<KafkaMessage> {
  const consumer = createConsumer(world, { groupId, topicList: [topic] }, config);
  const [message] = await consumeUntil(consumer, 1);
  assert.ok(message, 'no message was received');
  return message;
}

When(
  'a transactional producer for topic {string} aborts {string} and then commits {string}',
  async function (this: ScenarioContext, topic: string, aborted: string, committed: string) {
    const config = kafkaConfig({ ENABLE_IDEMPOTENCE: true, TRANSACTIONAL_ID: `txn-${topic}` });
    const producer = createProducer(this, topic, config);
    await producer.beginTransaction();
    await producer.produce(aborted);
    await producer.abortTransaction(30);
    await producer.beginTransaction();
    await producer.produce(committed);
    await producer.commitTransaction(30);
  },
);

When(
  'a transactional producer for topic {string} aborts and commits empty transactions and then commits {string}',
  async function (this: ScenarioContext, topic: string, committed: string) {
    const config = kafkaConfig({ ENABLE_IDEMPOTENCE: true, TRANSACTIONAL_ID: `txn-${topic}` });
    const producer = createProducer(this, topic, config);
    await producer.beginTransaction();
    await producer.abortTransaction(30);
    await producer.beginTransaction();
    await producer.commitTransaction(30);
    await producer.beginTransaction();
    await producer.produce(committed);
    await producer.commitTransaction(30);
  },
);

Then(
  'a read committed consumer on topic {string} with group {string} should first receive {string}',
  async function (this: ScenarioContext, topic: string, group: string, expected: string) {
    const message = await firstMessage(this, topic, group, kafkaConfig({ ISOLATION_LEVEL: 'read_committed' }));
    assert.equal(message.value?.toString(), expected);
  },
);

When('I use a producer with no transactional id for a transaction', async function (this: ScenarioContext) {
  const producer = createProducer(this, 'txn-setting-topic');
  await record(this, () => producer.beginTransaction());
});

When(
  'I produce {int} messages to topic {string} without flushing through a queue limited to {int} messages',
  async function (this: ScenarioContext, count: number, topic: string, capacity: number) {
    const producer = createProducer(this, topic, kafkaConfig({ QUEUE_BUFFERING_MAX_MESSAGES: capacity }));
    await record(this, async () => {
      for (let index = 0; index < count; index += 1) await producer.produce(`queued-${index}`);
      await producer.flush(30);
    });
  },
);

When(
  /^a producer sends a message with (no key|an empty key) to topic "([^"]*)"$/,
  async function (this: ScenarioContext, state: string, topic: string) {
    const producer = createProducer(this, topic);
    await producer.produce('keyless', state === 'no key' ? {} : { key: '' });
    await producer.close();
  },
);

Then(
  /^the message on topic "([^"]*)" should have (no key|an empty key)$/,
  async function (this: ScenarioContext, topic: string, state: string) {
    const message = await firstMessage(this, topic, `keyless-group-${topic}`);
    assert.deepEqual(message.key, state === 'no key' ? null : Buffer.alloc(0));
  },
);

When('a producer is closed and then used', async function (this: ScenarioContext) {
  const producer = createProducer(this, 'closed-producer-topic');
  await producer.listTopics();
  await producer.close();
  await record(this, () => producer.produce('after-close'));
});

When(
  'a consumer with an on_commit callback commits a message of topic {string} asynchronously',
  async function (this: ScenarioContext, topic: string) {
    const producer = createProducer(this, topic);
    await producer.produce('commit-callback');
    await producer.close();
    const outcomes: [unknown, KafkaTopicPartitionOffset[]][] = [];
    const consumer = createConsumer(this, {
      groupId: 'on-commit-group',
      topicList: [topic],
      onCommit: (error, partitions) => outcomes.push([error, partitions]),
    });
    const [message] = await consumeUntil(consumer, 1);
    await consumer.commit(message, true);
    await eventually(() => outcomes[0], { timeoutMs: 20_000, description: 'the on_commit callback' });
    this.store('kafka_commits', outcomes);
  },
);

Then('the on_commit callback should have reported a successful commit', function (this: ScenarioContext) {
  const [outcome] = this.require<[unknown, KafkaTopicPartitionOffset[]][]>('kafka_commits');
  assert.equal(outcome?.[0], null);
});

When(
  'a consumer subscribes to topic {string} with an on_assign callback',
  async function (this: ScenarioContext, topic: string) {
    const assigned: KafkaTopicPartition[] = [];
    const consumer = createConsumer(this, { groupId: 'on-assign-group', topicList: [topic] });
    await consumer.subscribe([topic], {
      onAssign: (partitions) => {
        assigned.push(...partitions);
      },
    });
    await eventually(async () => {
      await consumer.poll(1);
      return assigned.length > 0 || undefined;
    }, { timeoutMs: 30_000, description: 'the on_assign callback' });
    this.store('kafka_assigned', assigned);
  },
);

Then('the on_assign callback should have received partitions of topic {string}', function (this: ScenarioContext, topic: string) {
  const assigned = this.require<KafkaTopicPartition[]>('kafka_assigned');
  assert.ok(assigned.length > 0 && assigned.every((partition) => partition.topic === topic));
});

Then(
  'a consumer assigned to partition {int} of topic {string} should receive message {string}',
  async function (this: ScenarioContext, partition: number, topic: string, expected: string) {
    const consumer = createConsumer(this, { groupId: 'assigned-group', partitionList: [{ topic, partition }] });
    const [message] = await consumeUntil(consumer, 1);
    assert.equal(message?.value?.toString(), expected);
  },
);

Then(
  'a consumer polling topic {string} with group {string} should receive message {string}',
  async function (this: ScenarioContext, topic: string, group: string, expected: string) {
    const consumer = createConsumer(this, { groupId: group, topicList: [topic] });
    const message = await eventually(() => consumer.poll(1), { timeoutMs: 30_000, description: 'a polled message' });
    assert.equal(message.value?.toString(), expected);
  },
);

Then(
  'a consumer polling the empty topic {string} with group {string} should receive nothing',
  async function (this: ScenarioContext, topic: string, group: string) {
    const consumer = createConsumer(this, { groupId: group, topicList: [topic] });
    assert.equal(await consumer.poll(3), undefined);
  },
);

When(
  'a producer for topic {string} produces {string} without flushing and is closed',
  async function (this: ScenarioContext, topic: string, value: string) {
    const producer = createProducer(this, topic);
    await producer.produce(value);
    await producer.close();
  },
);

Then('a producer for topic {string} should list that topic', async function (this: ScenarioContext, topic: string) {
  const producer: KafkaProducerAdapter = producerFor(this, topic);
  const metadata = await producer.listTopics({ topic });
  assert.deepEqual([...metadata.topics.keys()], [topic]);
});
