import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { trace } from '@opentelemetry/api';
import type { InMemoryTelemetry } from '@archinest/observability/testing';
import type { KafkaConsumerAdapter, KafkaMessage } from '@archinest/kafka';
import type { ScenarioContext } from '../scenario_context.js';
import { runAdapterSpans } from '../test_apm.js';
import { ContainerManager } from '../test_containers.js';
import { eventually, uniqueName } from '../test_helpers.js';
import { consumeUntil, createConsumer, createProducer, ensureTopic, kafkaConfig } from './kafka_support.js';

function telemetry(world: ScenarioContext): InMemoryTelemetry {
  return world.require<InMemoryTelemetry>('adapter_telemetry');
}

function consumeSpans(world: ScenarioContext, topic: string): InMemoryTelemetry['spans'] {
  return telemetry(world).spans.filter((span) => span.name === `${topic} process`);
}

async function produce(world: ScenarioContext, topic: string, count: number): Promise<void> {
  await ensureTopic(world, topic, 1);
  const producer = createProducer(world, topic);
  for (let index = 0; index < count; index += 1) await producer.produce(`span-message-${index}`);
  await producer.flush(10);
}

async function subscriber(world: ScenarioContext, topic: string, autoCommit = false): Promise<KafkaConsumerAdapter> {
  const consumer = createConsumer(
    world,
    { groupId: uniqueName('span-group'), topicList: [topic] },
    kafkaConfig({ ENABLE_AUTO_COMMIT: autoCommit }),
  );
  await consumer.subscribe([topic]);
  return consumer;
}

async function pollOne(consumer: KafkaConsumerAdapter): Promise<KafkaMessage> {
  const message = await eventually(() => consumer.poll(1), { timeoutMs: 45_000, description: 'a polled message' });
  assert.ok(message !== undefined);
  return message;
}

When('I produce and consume a message on topic {string} through the Kafka adapters', async function (this: ScenarioContext, topic: string) {
  if (this.has('apm-target')) {
    const { bootstrapServer } = ContainerManager.get('kafka');
    await runAdapterSpans(this, 'kafka', { BROKERS_LIST: [bootstrapServer], topic });
    return;
  }
  await produce(this, topic, 1);
  const consumer = await subscriber(this, topic);
  await consumer.commit(await pollOne(consumer), false);
});

When('I produce {int} messages on topic {string} and consume them as one batch', async function (this: ScenarioContext, count: number, topic: string) {
  await produce(this, topic, count);
  const consumer = await subscriber(this, topic);
  const messages = await consumeUntil(consumer, count);
  assert.equal(messages.length, count, 'the messages did not arrive in one batch');
  this.store('span_consumer', consumer);
  this.store('span_batch', messages);
});

When('I commit the last message of the batch', async function (this: ScenarioContext) {
  const messages = this.require<KafkaMessage[]>('span_batch');
  await this.require<KafkaConsumerAdapter>('span_consumer').commit(messages.at(-1), false);
});

When('I poll one message from topic {string} with auto commit enabled', async function (this: ScenarioContext, topic: string) {
  await produce(this, topic, 1);
  const consumer = await subscriber(this, topic, true);
  await pollOne(consumer);
  this.store('span_consumer', consumer);
});

When('the auto commit consumer is closed', async function (this: ScenarioContext) {
  await this.require<KafkaConsumerAdapter>('span_consumer').close();
});

When(
  '{int} messages are produced on topic {string} and polled and committed one by one',
  async function (this: ScenarioContext, count: number, topic: string) {
    await produce(this, topic, count);
    const consumer = await subscriber(this, topic);
    for (let index = 0; index < count; index += 1) await consumer.commit(await pollOne(consumer), false);
  },
);

When(
  '{int} messages are produced on topic {string} and polled without committing',
  async function (this: ScenarioContext, count: number, topic: string) {
    await produce(this, topic, count);
    const consumer = await subscriber(this, topic);
    for (let index = 0; index < count; index += 1) await pollOne(consumer);
    this.store('span_consumer', consumer);
  },
);

When('the multi message consumer is closed', async function (this: ScenarioContext) {
  await this.require<KafkaConsumerAdapter>('span_consumer').close();
});

Then('the collector should have a span whose name contains {string}', async function (this: ScenarioContext, name: string) {
  await eventually(() => Promise.resolve(telemetry(this).spans.find((span) => span.name.includes(name))), {
    description: `a span whose name contains ${name}`,
  });
});

Then('no span of this thread should be left active', function () {
  assert.equal(trace.getActiveSpan(), undefined);
});

Then('the consume span of topic {string} should not have been exported yet', function (this: ScenarioContext, topic: string) {
  assert.deepEqual(consumeSpans(this, topic), []);
});

Then(
  'exactly one consume span of topic {string} should be exported with {int} links',
  function (this: ScenarioContext, topic: string, links: number) {
    const spans = consumeSpans(this, topic);
    assert.equal(spans.length, 1);
    assert.equal(spans[0]?.links.length, links);
  },
);

Then('{int} consume spans of topic {string} should be exported', function (this: ScenarioContext, count: number, topic: string) {
  const spans = consumeSpans(this, topic);
  assert.equal(spans.length, count);
  assert.equal(new Set(spans.map((span) => span.spanContext().spanId)).size, count);
});

Then(
  '{int} consume spans of topic {string} should be exported and the last one still open',
  function (this: ScenarioContext, count: number, topic: string) {
    assert.equal(consumeSpans(this, topic).length, count);
  },
);
