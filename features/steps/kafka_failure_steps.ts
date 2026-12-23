import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { KafkaConfigSection } from '@archinest/core';
import type { KafkaProducerAdapter } from '@archinest/kafka';
import { Given, Then, When } from '@cucumber/cucumber';
import {
  AuthenticationError,
  MultipleErrors,
  NetworkError,
  ProtocolError,
  TimeoutError,
  UserError,
} from '@platformatic/kafka';
import type { ScenarioContext } from '../scenario_context.js';
import { captureError, errorName } from '../test_helpers.js';
import { collectLogs, createAdmin, createConsumer, createProducer, record, unreachableConfig } from './kafka_support.js';

function clientFailure(code: string): Error {
  if (code === '_MSG_TIMED_OUT' || code === '_TIMED_OUT') return new TimeoutError('request timed out');
  if (code === '_TRANSPORT') return new NetworkError('transport failure');
  if (code === '_ALL_BROKERS_DOWN') {
    return new MultipleErrors('all brokers are down', [new NetworkError('broker 1'), new NetworkError('broker 2')]);
  }
  if (code === '_AUTHENTICATION') return new AuthenticationError('authentication failed');
  if (code === '_INVALID_ARG') return new UserError('invalid argument');
  return new ProtocolError(code === 'UNKNOWN_TOPIC_OR_PART' ? 'UNKNOWN_TOPIC_OR_PARTITION' : code);
}

function broker(world: ScenarioContext): KafkaConfigSection {
  return world.require<KafkaConfigSection>('kafka_unreachable');
}

async function pendingProducer(world: ScenarioContext, updates: Partial<KafkaConfigSection>): Promise<KafkaProducerAdapter> {
  const config = Object.assign(await unreachableConfig(), updates);
  const producer = createProducer(world, 'pending-topic', config);
  await producer.produce('never-delivered');
  return producer;
}

Given('an unreachable Kafka broker', async function (this: ScenarioContext) {
  this.store('kafka_unreachable', await unreachableConfig());
});

When('I validate the health of a producer on that broker', async function (this: ScenarioContext) {
  const producer = createProducer(this, 'health-topic', broker(this));
  await record(this, () => producer.validateHealthiness());
});

When(/^I list topics with the (admin|producer) adapter on that broker$/, async function (this: ScenarioContext, kind: string) {
  const adapter = kind === 'admin' ? createAdmin(this, broker(this)) : createProducer(this, 't', broker(this));
  await record(this, () => adapter.listTopics({ timeout: 1 }));
});

When(
  /^I list topics with the (admin|producer) adapter on that broker with the default timeout set to (\d+) ms$/,
  async function (this: ScenarioContext, kind: string, timeout: string) {
    const config = Object.assign(broker(this), { LIST_TOPICS_TIMEOUT_MS: Number(timeout) });
    const adapter = kind === 'admin' ? createAdmin(this, config) : createProducer(this, 't', config);
    const started = Date.now();
    await record(this, () => adapter.listTopics());
    this.store('kafka_elapsed', (Date.now() - started) / 1000);
  },
);

Then('listing topics should have waited at least {float} seconds', function (this: ScenarioContext, seconds: number) {
  assert.ok(this.require<number>('kafka_elapsed') >= seconds - 0.05);
});

When(
  'I produce {int} messages with a producer whose queue holds only {int} message on that broker',
  async function (this: ScenarioContext, count: number, capacity: number) {
    const config = Object.assign(broker(this), {
      QUEUE_BUFFERING_MAX_MESSAGES: capacity,
      RETRY_BACKOFF_MS: 2000,
      DELIVERY_TIMEOUT_MS: 4000,
    });
    const producer = createProducer(this, 'full-queue-topic', config);
    await record(this, async () => {
      for (let index = 0; index < count; index += 1) await producer.produce(`queued-${index}`);
    });
  },
);

When(
  'a producer on that broker fails to deliver {string} with key {string} to topic {string}',
  async function (this: ScenarioContext, payload: string, key: string, topic: string) {
    const logs = collectLogs(this, 'error');
    const producer = createProducer(this, topic, Object.assign(broker(this), { MESSAGE_TIMEOUT_MS: 1000 }));
    const outcomes: unknown[] = [];
    await producer.produce(payload, { key, onDelivery: (error) => outcomes.push(error) });
    await producer.flush(10);
    this.store('kafka_outcomes', outcomes);
    this.store('kafka_logs', logs);
  },
);

Then('the delivery failure should be passed to the on_delivery callback', function (this: ScenarioContext) {
  const outcomes = this.require<unknown[]>('kafka_outcomes');
  assert.equal(outcomes.length, 1);
  assert.ok(outcomes[0] instanceof Error);
});

Then('the logs should mention topic {string} but not {string}', function (this: ScenarioContext, topic: string, payload: string) {
  const logs = this.require<string[]>('kafka_logs').join('\n');
  assert.ok(logs.includes(`topic=${topic}`), logs);
  assert.ok(!logs.includes(payload), 'the payload was logged');
});

When('a producer with a pending message on that broker is closed twice', async function (this: ScenarioContext) {
  const producer = await pendingProducer(this, { MESSAGE_TIMEOUT_MS: 1000 });
  const started = Date.now();
  await record(this, async () => {
    await producer.close();
    await producer.close();
  });
  this.store('kafka_elapsed', (Date.now() - started) / 1000);
});

Then('the close should have finished within {int} seconds without an error', function (this: ScenarioContext, seconds: number) {
  assert.equal(this.get('kafka_error'), undefined);
  assert.ok(this.require<number>('kafka_elapsed') < seconds);
});

When(
  'a producer with a pending message on that broker is flushed with a timeout of {int} second',
  async function (this: ScenarioContext, seconds: number) {
    const producer = await pendingProducer(this, { RETRY_BACKOFF_MS: 2000, DELIVERY_TIMEOUT_MS: 4000 });
    await record(this, () => producer.flush(seconds));
  },
);

When('the adapters handle a Kafka failure with code {word}', async function (this: ScenarioContext, code: string) {
  const admin = createAdmin(this, await unreachableConfig());
  const client = Reflect.get(admin, 'admin') as object;
  Reflect.set(client, 'createTopics', () => Promise.reject(clientFailure(code)));
  await record(this, () => admin.createTopic('failing-topic'));
});

When(/^a consumer (poll|consume)s a message that carries the Kafka error (\w+)$/, async function (this: ScenarioContext, operation: string, code: string) {
  const consumer = createConsumer(this, { groupId: 'error-message-group', topicList: ['error-topic'] }, await unreachableConfig());
  const source = Reflect.get(consumer, 'source') as object;
  const client = Reflect.get(source, 'consumer') as object;
  const stream = Object.assign(new EventEmitter(), {
    pause: () => undefined,
    resume: () => undefined,
    close: () => Promise.resolve(),
  });
  Reflect.set(client, 'consume', () => {
    setImmediate(() => stream.emit('partitionError', clientFailure(code)));
    return Promise.resolve(stream);
  });
  await record(this, async () => {
    const result = operation === 'poll' ? await consumer.poll(1) : await consumer.batchConsume(500, 1);
    this.store('kafka_result', result);
  });
});

Then('the consumer should have received nothing', function (this: ScenarioContext) {
  assert.equal(this.get('kafka_error'), undefined);
  assert.deepEqual(this.get('kafka_result') ?? [], []);
});

When('I poll a consumer subscribed to an invalid topic pattern twice', async function (this: ScenarioContext) {
  const errors: unknown[] = [];
  for (let attempt = 0; attempt < 2; attempt += 1) {
    errors.push(
      await captureError(() => createConsumer(this, { groupId: 'invalid-pattern-group', topicList: ['^('] }).poll(1)),
    );
  }
  assert.deepEqual(errors.map(errorName), ['InvalidArgumentError', 'InvalidArgumentError']);
  this.store('kafka_error', errors[0]);
});

function openSockets(): number {
  return process.getActiveResourcesInfo().filter((resource) => resource.startsWith('TCP')).length;
}

When(
  /^I create (\d+) consumers that fail with (no topics|an invalid subscription)$/,
  async function (this: ScenarioContext, count: string, failure: string) {
    const before = openSockets();
    const errors: unknown[] = [];
    for (let attempt = 0; attempt < Number(count); attempt += 1) {
      const topicList = failure === 'no topics' ? [] : ['^('];
      errors.push(await captureError(() => createConsumer(this, { groupId: 'failing-init-group', topicList })));
    }
    assert.equal(new Set(errors.map(errorName)).size, 1);
    this.store('kafka_sockets_added', openSockets() - before);
    this.store('kafka_error', errors[0]);
  },
);

Then('no librdkafka client should be left running', function (this: ScenarioContext) {
  assert.ok(this.require<number>('kafka_sockets_added') <= 0);
});
