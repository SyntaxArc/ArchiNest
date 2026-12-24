import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { KafkaConfigSection } from '@archinest/core';
import { KafkaAdminAdapter, KafkaConsumerAdapter, KafkaProducerAdapter } from '@archinest/kafka';
import type { KafkaConsumerOptions, KafkaMessage } from '@archinest/kafka';
import { Logger } from '@nestjs/common';
import type { ScenarioContext } from '../scenario_context.js';
import { ContainerManager } from '../test_containers.js';
import { captureError, eventually } from '../test_helpers.js';

interface CodecRegistry {
  apiPaths: Record<string, string>;
  loadApi: (name: string) => Promise<unknown>;
}

async function preloadKafkaCodecs(): Promise<void> {
  const entry = import.meta.resolve('@platformatic/kafka');
  const { loadApi } = (await import(new URL('./apis/lazy.js', entry).href)) as Pick<CodecRegistry, 'loadApi'>;
  const { apiPaths } = (await import(new URL('./apis/loaders.js', entry).href)) as Pick<CodecRegistry, 'apiPaths'>;
  await Promise.all(Object.keys(apiPaths).map((name) => loadApi(name)));
}

await preloadKafkaCodecs();

export function kafkaConfig(updates: Partial<KafkaConfigSection> = {}): KafkaConfigSection {
  const config = new KafkaConfigSection();
  config.BROKERS_LIST = [ContainerManager.get('kafka').bootstrapServer];
  return Object.assign(config, updates);
}

export async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

export async function unreachableConfig(updates: Partial<KafkaConfigSection> = {}): Promise<KafkaConfigSection> {
  return kafkaConfig({ BROKERS_LIST: [`127.0.0.1:${await closedPort()}`], ...updates });
}

export function createAdmin(world: ScenarioContext, config = kafkaConfig()): KafkaAdminAdapter {
  const admin = new KafkaAdminAdapter(config);
  world.onCleanup(() => admin.close());
  return admin;
}

export function createProducer(world: ScenarioContext, topic: string, config = kafkaConfig()): KafkaProducerAdapter {
  const producer = new KafkaProducerAdapter(topic, config);
  world.onCleanup(() => producer.close());
  return producer;
}

export function createConsumer(
  world: ScenarioContext,
  options: KafkaConsumerOptions,
  config = kafkaConfig(),
): KafkaConsumerAdapter {
  const consumer = new KafkaConsumerAdapter(options, config);
  world.onCleanup(() => consumer.close());
  return consumer;
}

export function admin(world: ScenarioContext): KafkaAdminAdapter {
  const existing = world.get<KafkaAdminAdapter>('kafka_admin');
  if (existing !== undefined) return existing;
  const created = createAdmin(world);
  world.store('kafka_admin', created);
  return created;
}

export function producerFor(world: ScenarioContext, topic: string): KafkaProducerAdapter {
  const key = `producer_${topic}`;
  const existing = world.get<KafkaProducerAdapter>(key);
  if (existing !== undefined) return existing;
  const created = createProducer(world, topic);
  world.store(key, created);
  return created;
}

export function consumerFor(world: ScenarioContext, topic: string, groupId: string): KafkaConsumerAdapter {
  const key = `consumer_${topic}_${groupId}`;
  const existing = world.get<KafkaConsumerAdapter>(key);
  if (existing !== undefined) return existing;
  const created = createConsumer(world, { groupId, topicList: [topic] });
  world.store(key, created);
  return created;
}

export async function topicExists(world: ScenarioContext, topic: string): Promise<boolean> {
  return (await admin(world).listTopics()).topics.has(topic);
}

export async function ensureTopic(world: ScenarioContext, topic: string, numPartitions?: number): Promise<void> {
  if (await topicExists(world, topic)) return;
  await admin(world).createTopic(topic, numPartitions === undefined ? {} : { numPartitions });
  await eventually(async () => (await topicExists(world, topic)) || undefined, { description: `topic ${topic}` });
}

export async function consumeUntil(consumer: KafkaConsumerAdapter, count: number): Promise<KafkaMessage[]> {
  const messages: KafkaMessage[] = [];
  const deadline = Date.now() + 45_000;
  while (messages.length < count && Date.now() < deadline) {
    messages.push(...(await consumer.batchConsume(count - messages.length, 5)));
  }
  return messages;
}

export async function record(world: ScenarioContext, action: () => unknown): Promise<void> {
  world.store('kafka_error', await captureError(action));
}

export function collectLogs(world: ScenarioContext, level: 'error' | 'warn'): string[] {
  const lines: string[] = [];
  const original = Object.getOwnPropertyDescriptor(Logger.prototype, level);
  const capture = (message: unknown): void => {
    lines.push(String(message));
  };
  Object.defineProperty(Logger.prototype, level, { value: capture, configurable: true, writable: true });
  world.onCleanup(() => {
    if (original !== undefined) Object.defineProperty(Logger.prototype, level, original);
  });
  return lines;
}
