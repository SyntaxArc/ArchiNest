import assert from 'node:assert/strict';
import type { KafkaConsumerAdapter, KafkaMessage } from '@archinest/kafka';
import { Given, Then, When } from '@cucumber/cucumber';
import type { ScenarioContext } from '../scenario_context.js';
import { errorName, eventually } from '../test_helpers.js';
import {
  admin,
  consumeUntil,
  consumerFor,
  ensureTopic,
  producerFor,
  record,
  topicExists,
} from './kafka_support.js';

async function commitAndRemember(world: ScenarioContext, consumer: KafkaConsumerAdapter, message?: KafkaMessage): Promise<void> {
  await record(world, () => consumer.commit(message, false));
}

function received(world: ScenarioContext): KafkaMessage[] {
  return world.require<KafkaMessage[]>('kafka_messages');
}

async function send(world: ScenarioContext, topic: string, value: string, key?: string): Promise<void> {
  const producer = producerFor(world, topic);
  const failures: unknown[] = [];
  await producer.produce(value, {
    ...(key === undefined ? {} : { key }),
    onDelivery: (error) => {
      if (error !== null) failures.push(error);
    },
  });
  await producer.flush(10);
  assert.deepEqual(failures, []);
}

function failureChain(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current instanceof Error; depth += 1) {
    parts.push(`${current.name}: ${current.message}`);
    current = current instanceof AggregateError ? current.errors[0] : current.cause;
  }
  return parts.join(' <- ');
}

Given('a configured Kafka admin adapter', async function (this: ScenarioContext) {
  try {
    await admin(this).listTopics();
  } catch (error) {
    throw new Error(`Kafka admin adapter is not ready: ${failureChain(error)}`, { cause: error });
  }
});

Given('a test topic named {string}', async function (this: ScenarioContext, topic: string) {
  await ensureTopic(this, topic);
});

Given('a topic named {string} exists', async function (this: ScenarioContext, topic: string) {
  await ensureTopic(this, topic);
});

Given('a single partition topic named {string}', async function (this: ScenarioContext, topic: string) {
  await ensureTopic(this, topic, 1);
});

Given('a Kafka producer for topic {string}', async function (this: ScenarioContext, topic: string) {
  await producerFor(this, topic).validateHealthiness();
});

Given(
  'a Kafka consumer subscribed to topic {string} with group {string}',
  async function (this: ScenarioContext, topic: string, group: string) {
    await consumerFor(this, topic, group).subscribe([topic]);
  },
);

When('I create a topic named {string}', async function (this: ScenarioContext, topic: string) {
  await ensureTopic(this, topic);
});

When('I delete the topic {string}', async function (this: ScenarioContext, topic: string) {
  await admin(this).deleteTopic([topic]);
});

When('I produce a message {string} to topic {string}', async function (this: ScenarioContext, value: string, topic: string) {
  await send(this, topic, value);
});

When(
  'I produce one message {string} with key {string} to topic {string}',
  async function (this: ScenarioContext, value: string, key: string, topic: string) {
    await send(this, topic, value, key);
  },
);

When('I produce {int} messages to topic {string}', async function (this: ScenarioContext, count: number, topic: string) {
  for (let index = 0; index < count; index += 1) await send(this, topic, `message-${index + 1}`);
});

When('I validate the producer health for topic {string}', async function (this: ScenarioContext, topic: string) {
  await record(this, () => producerFor(this, topic).validateHealthiness());
});

When('I close the producer for topic {string}', async function (this: ScenarioContext, topic: string) {
  await producerFor(this, topic).close();
});

When(
  'I commit without message for topic {string} with group {string}',
  async function (this: ScenarioContext, topic: string, group: string) {
    await commitAndRemember(this, consumerFor(this, topic, group));
  },
);

When(/^I try to (create an existing|delete a missing) topic "([^"]*)"$/, async function (this: ScenarioContext, operation: string, topic: string) {
  if (operation === 'create an existing') {
    await ensureTopic(this, topic);
    await record(this, () => admin(this).createTopic(topic));
  } else {
    await record(this, () => admin(this).deleteTopic([topic]));
  }
});

Then('the topic {string} should exist', async function (this: ScenarioContext, topic: string) {
  await eventually(async () => (await topicExists(this, topic)) || undefined, { description: `topic ${topic}` });
});

Then('the topic {string} should not exist', async function (this: ScenarioContext, topic: string) {
  await eventually(async () => !(await topicExists(this, topic)) || undefined, { description: `removal of ${topic}` });
});

Then('the topic list should include {string}', async function (this: ScenarioContext, topic: string) {
  assert.ok(await topicExists(this, topic));
});

Then(
  'the consumer should receive message {string} from topic {string} with group {string}',
  async function (this: ScenarioContext, expected: string, topic: string, group: string) {
    const messages = await consumeUntil(consumerFor(this, topic, group), 1);
    assert.equal(messages[0]?.value?.toString(), expected);
    this.store('kafka_messages', messages);
  },
);

Then(
  'the consumer should receive {int} messages from topic {string} with group {string}',
  async function (this: ScenarioContext, count: number, topic: string, group: string) {
    const messages = await consumeUntil(consumerFor(this, topic, group), count);
    assert.equal(messages.length, count);
    this.store('kafka_messages', messages);
  },
);

Then('the received message should have key {string}', function (this: ScenarioContext, key: string) {
  assert.equal(received(this)[0]?.key?.toString(), key);
});

Then(
  'I commit the consumed offset for topic {string} with group {string}',
  async function (this: ScenarioContext, topic: string, group: string) {
    await commitAndRemember(this, consumerFor(this, topic, group), received(this)[0]);
  },
);

Then('I commit the batch for topic {string} with group {string}', async function (this: ScenarioContext, topic: string, group: string) {
  assert.ok(received(this).length > 0);
  await commitAndRemember(this, consumerFor(this, topic, group));
});

Then(/^the (?:null )?commit should succeed$/, function (this: ScenarioContext) {
  assert.equal(this.get('kafka_error'), undefined);
});

Then('the producer health check should pass', function (this: ScenarioContext) {
  assert.equal(this.get('kafka_error'), undefined);
});

Then('producing to the closed producer for topic {string} should fail', async function (this: ScenarioContext, topic: string) {
  await record(this, () => producerFor(this, topic).produce('after-close'));
  assert.equal(errorName(this.get('kafka_error')), 'FailedPreconditionError');
});

Then('the Kafka operation should raise {string}', function (this: ScenarioContext, name: string) {
  assert.equal(errorName(this.get('kafka_error')), name);
});

Then('the Kafka operation should raise one of {string}', function (this: ScenarioContext, names: string) {
  const actual = errorName(this.get('kafka_error'));
  assert.ok(names.split(',').map((name) => name.trim()).includes(actual), `raised ${actual}`);
});

Then('the Kafka operation should raise nothing', function (this: ScenarioContext) {
  assert.equal(this.get('kafka_error'), undefined);
});
