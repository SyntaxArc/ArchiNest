import { Logger } from '@nestjs/common';
import { Consumer } from '@platformatic/kafka';
import type { Message, MessagesStream } from '@platformatic/kafka';
import { PermissionDeniedError, ServiceUnavailableError, UnauthenticatedError } from '@archinest/core';
import type { BaseError, KafkaConfigSection } from '@archinest/core';
import type { KafkaMessage, SubscribeCallbacks } from '../ports/kafka.types.js';
import { consumerOptions, retryBackoffMs } from './client-options.js';
import { whenCoordinatorReady } from './coordinator-wait.js';
import { protocolCodes, toKafkaError } from './error-mapping.js';
import { MessageQueue } from './message-queue.js';
import type { CommitOffset, MessageSource } from './message-source.js';

const HIGH_WATER_MARK = 1000;
const MAX_FETCH_WAIT_MS = 500;
const FALLBACK = { earliest: 'earliest', latest: 'latest', none: 'fail' } as const;

export type PartitionOwnership = (topic: string, partition: number) => boolean;

type Stream = MessagesStream<Buffer, Buffer, Buffer, Buffer>;

export function toKafkaMessage(message: Message<Buffer, Buffer, Buffer, Buffer>): KafkaMessage {
  return {
    topic: message.topic,
    partition: message.partition,
    offset: message.offset,
    leaderEpoch: message.leaderEpoch,
    key: message.key ?? null,
    value: message.value ?? null,
    headers: new Map([...message.headers].map(([name, value]) => [name.toString(), value])),
    timestamp: message.timestamp,
  };
}

export class GroupSource implements MessageSource {
  private readonly logger = new Logger('KafkaConsumer');
  private readonly queue = new MessageQueue();
  private readonly consumer: Consumer<Buffer, Buffer, Buffer, Buffer>;
  private stream: Stream | undefined;
  private starting: Promise<void> | undefined;
  private leaving: Promise<void> | undefined;
  private pollDeadline: NodeJS.Timeout | undefined;
  private closing = false;

  constructor(
    private readonly config: KafkaConfigSection,
    groupId: string,
    private readonly topics: readonly string[],
    callbacks: SubscribeCallbacks,
    private readonly revoke: (isOwned: PartitionOwnership) => void,
  ) {
    this.consumer = new Consumer(consumerOptions(config, groupId));
    this.consumer.on('consumer:group:join', (payload) => {
      this.purge(payload.assignments ?? []);
      this.notify(callbacks.onAssign, payload.assignments);
    });
    this.consumer.on('consumer:group:rebalance', () => {
      this.queue.clear();
      this.notify(callbacks.onRevoke, this.consumer.assignments);
    });
  }

  private purge(assignments: readonly { topic: string; partitions: number[] }[]): void {
    while (this.stream !== undefined && this.stream.read() !== null);
    this.queue.clear();
    const owned = new Set(assignments.flatMap(({ topic, partitions }) => partitions.map((partition) => `${topic}:${partition}`)));
    this.revoke((topic, partition) => owned.has(`${topic}:${partition}`));
  }

  async start(): Promise<void> {
    await this.leaving;
    this.starting ??= whenCoordinatorReady(() => this.open(), {
      timeoutMs: this.config.REQUEST_TIMEOUT_MS,
      backoffMs: retryBackoffMs(this.config),
      abandoned: () => this.closing,
    }).catch((error: unknown) => {
      this.starting = undefined;
      throw toKafkaError(error, 'subscribe');
    });
    return this.starting;
  }

  async take(count: number, timeoutMs: number): Promise<KafkaMessage[]> {
    const deadline = Date.now() + timeoutMs;
    await this.start();
    clearTimeout(this.pollDeadline);
    try {
      await this.queue.waitFor(count, deadline);
      const messages = this.queue.take(count);
      if (this.queue.size < HIGH_WATER_MARK) this.stream?.resume();
      return messages;
    } finally {
      this.awaitNextPoll();
    }
  }

  async commit(offsets: readonly CommitOffset[]): Promise<void> {
    await this.consumer.commit({
      offsets: offsets.map(({ topic, partition, offset, leaderEpoch }) => ({ topic, partition, offset, leaderEpoch })),
    });
  }

  async close(): Promise<void> {
    this.closing = true;
    await this.starting?.catch(() => undefined);
    await this.leaving;
    clearTimeout(this.pollDeadline);
    const stream = this.stream;
    this.stream = undefined;
    await stream?.close();
    await this.consumer.close(true);
  }

  private async abandonGroup(): Promise<void> {
    try {
      await new Promise<void>((resolve, reject) => {
        this.consumer.leaveGroup(true, (error: Error | null) => (error === null || error === undefined ? resolve() : reject(error)));
      });
    } catch (error) {
      this.logger.warn(`Leaving the consumer group failed: ${toKafkaError(error, 'leaveGroup').message}`);
    }
  }

  private async open(): Promise<void> {
    const stream = await this.consumer.consume({
      topics: [...this.topics],
      mode: 'committed',
      fallbackMode: FALLBACK[this.config.AUTO_OFFSET_RESET],
      maxWaitTime: MAX_FETCH_WAIT_MS,
      autocommit: false,
    });
    stream.on('data', (message) => {
      this.queue.push(toKafkaMessage(message));
      if (this.queue.size >= HIGH_WATER_MARK) stream.pause();
    });
    stream.on('partitionError', (error) => this.observe(error));
    stream.on('fetchError', (error) => this.observe(error));
    stream.on('error', (error) => {
      this.queue.fail(toKafkaError(error, 'poll'));
      this.stream = undefined;
      this.starting = undefined;
    });
    this.stream = stream;
    this.awaitNextPoll();
  }

  private awaitNextPoll(): void {
    clearTimeout(this.pollDeadline);
    if (this.closing || this.stream === undefined) return;
    this.pollDeadline = setTimeout(() => this.leave(), this.config.MAX_POLL_INTERVAL_MS);
    this.pollDeadline.unref();
  }

  private leave(): void {
    this.logger.warn(`Leaving the consumer group: no poll within ${this.config.MAX_POLL_INTERVAL_MS} ms; the next poll rejoins`);
    this.stream = undefined;
    this.starting = undefined;
    this.queue.clear();
    this.revoke(() => false);
    this.leaving = this.abandonGroup().finally(() => {
      this.leaving = undefined;
    });
  }

  private observe(error: Error): void {
    const mapped: BaseError = toKafkaError(error, 'poll');
    const raised =
      mapped instanceof UnauthenticatedError ||
      mapped instanceof PermissionDeniedError ||
      (protocolCodes(error).length === 0 && mapped instanceof ServiceUnavailableError);
    if (raised) this.queue.fail(mapped);
    else this.logger.warn(`Consumer error: ${error.message}`);
  }

  private notify(
    callback: SubscribeCallbacks['onAssign'],
    assignments: readonly { topic: string; partitions: number[] }[] | null | undefined,
  ): void {
    if (callback === undefined) return;
    const partitions = (assignments ?? []).flatMap(({ topic, partitions: numbers }) =>
      numbers.map((partition) => ({ topic, partition })),
    );
    const report = (error: unknown): void => {
      this.logger.error('A rebalance callback raised an exception', error instanceof Error ? error.stack : undefined);
    };
    try {
      void Promise.resolve(callback(partitions)).catch(report);
    } catch (error) {
      report(error);
    }
  }
}
