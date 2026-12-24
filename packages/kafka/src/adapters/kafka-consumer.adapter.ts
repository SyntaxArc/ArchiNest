import { Logger } from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import { BaseConfig, InvalidArgumentError } from '@archinest/core';
import type { KafkaConfigSection } from '@archinest/core';
import { KafkaConsumerPort } from '../ports/kafka-consumer.port.js';
import type {
  KafkaConsumerOptions,
  KafkaMessage,
  KafkaTopicPartition,
  KafkaTopicPartitionOffset,
  SubscribeCallbacks,
} from '../ports/kafka.types.js';
import { AssignedSource } from '../internal/assigned-source.js';
import { assertValidConfig } from '../internal/client-options.js';
import { toKafkaConfigurationError, toKafkaError } from '../internal/error-mapping.js';
import { GroupSource } from '../internal/group-source.js';
import type { PartitionOwnership } from '../internal/group-source.js';
import type { CommitOffset, MessageSource } from '../internal/message-source.js';
import { ProcessingChannel } from '../internal/processing-channel.js';
import { requireSubscription, requireTopicNames } from '../internal/topic-names.js';

const AUTO_COMMIT_INTERVAL_MS = 5000;

export class KafkaConsumerAdapter extends KafkaConsumerPort implements OnModuleDestroy {
  private readonly logger = new Logger(KafkaConsumerAdapter.name);
  private readonly consumed = new Map<string, CommitOffset>();
  private source: MessageSource | undefined;
  private autoCommit: NodeJS.Timeout | undefined;
  private closed = false;
  private readonly processing: ProcessingChannel;

  constructor(
    private readonly options: KafkaConsumerOptions,
    private readonly config: KafkaConfigSection = BaseConfig.globalConfig().KAFKA,
  ) {
    super();
    const { topicList, partitionList } = options;
    if (Boolean(topicList?.length) === Boolean(partitionList?.length)) {
      throw new InvalidArgumentError({
        argumentName: 'topicList or partitionList',
        reason: 'Exactly one of topicList or partitionList must be provided',
      });
    }
    assertValidConfig(config);
    this.processing = new ProcessingChannel(options.groupId);
    if (topicList !== undefined && topicList.length > 0) this.source = this.groupSource(topicList, {});
    else this.source = this.assignedSource(partitionList ?? []);
    if (config.ENABLE_AUTO_COMMIT) {
      this.autoCommit = setInterval(() => void this.commitOffsets(), AUTO_COMMIT_INTERVAL_MS);
      this.autoCommit.unref();
    }
  }

  async batchConsume(messagesNumber = 500, timeout = 1): Promise<KafkaMessage[]> {
    return this.receive(messagesNumber, timeout);
  }

  async poll(timeout = 1): Promise<KafkaMessage | undefined> {
    const [message] = await this.receive(1, timeout);
    return message;
  }

  async commit(message?: KafkaMessage, asynchronous = true): Promise<KafkaTopicPartitionOffset[] | undefined> {
    const committed = await this.commitOffsets(message, asynchronous);
    this.processing.end();
    return committed;
  }

  private async commitOffsets(message?: KafkaMessage, asynchronous = true): Promise<KafkaTopicPartitionOffset[] | undefined> {
    const offsets = message === undefined ? [...this.consumed.values()] : [this.after(message)];
    const partitions = offsets.map(({ topic, partition, offset }) => ({ topic, partition, offset }));
    const source = this.source;
    if (source === undefined || offsets.length === 0) return asynchronous ? undefined : partitions;
    const committing = source.commit(offsets).then(
      () => this.options.onCommit?.(null, partitions),
      (error: unknown) => {
        const mapped = toKafkaError(error, 'commit');
        this.logger.warn(`Offset commit failed: ${mapped.message}`);
        this.options.onCommit?.(mapped, partitions);
        if (!asynchronous) throw mapped;
      },
    );
    if (asynchronous) {
      committing.catch(() => this.logger.error('The onCommit callback raised an exception'));
      return undefined;
    }
    await committing;
    return partitions;
  }

  async subscribe(topicList: readonly string[], callbacks: SubscribeCallbacks = {}): Promise<void> {
    const next = this.groupSource(topicList, callbacks);
    await this.replace(next);
    await next.start();
  }

  async assign(partitionList: readonly KafkaTopicPartition[]): Promise<void> {
    await this.replace(this.assignedSource(partitionList));
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.autoCommit);
    try {
      if (this.config.ENABLE_AUTO_COMMIT) await this.commitOffsets(undefined, false);
      await this.source?.close();
    } catch (error) {
      throw toKafkaError(error, 'close');
    } finally {
      this.source = undefined;
      this.processing.end();
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.close();
  }

  private async receive(count: number, timeout: number): Promise<KafkaMessage[]> {
    if (this.source === undefined) throw new InvalidArgumentError({ argumentName: 'consumer', reason: 'the consumer is closed' });
    this.processing.end();
    const messages = await this.source.take(count, timeout * 1000);
    if (this.config.ENABLE_AUTO_OFFSET_STORE !== false) this.storeOffsets(messages);
    this.processing.start(messages);
    return messages;
  }

  private storeOffsets(messages: readonly KafkaMessage[]): void {
    for (const message of messages) this.consumed.set(`${message.topic}:${message.partition}`, this.after(message));
  }

  private after({ topic, partition, offset, leaderEpoch }: KafkaMessage): CommitOffset {
    return { topic, partition, offset: offset + 1n, leaderEpoch };
  }

  private async replace(next: MessageSource): Promise<void> {
    const previous = this.source;
    this.processing.end();
    this.consumed.clear();
    this.source = next;
    await previous?.close();
  }

  private forgetRevoked(isOwned: PartitionOwnership): void {
    for (const [key, { topic, partition }] of this.consumed) if (!isOwned(topic, partition)) this.consumed.delete(key);
  }

  private groupSource(topicList: readonly string[], callbacks: SubscribeCallbacks): GroupSource {
    requireSubscription(topicList, 'topicList');
    try {
      return new GroupSource(this.config, this.options.groupId, topicList, callbacks, (isOwned) => this.forgetRevoked(isOwned));
    } catch (error) {
      throw toKafkaConfigurationError(error, 'KafkaConsumer_init');
    }
  }

  private assignedSource(partitionList: readonly KafkaTopicPartition[]): AssignedSource {
    if (partitionList.some(({ offset }) => offset !== undefined && offset < 0n)) {
      throw new InvalidArgumentError({ argumentName: 'partitionList', reason: 'offsets must not be negative' });
    }
    requireTopicNames(partitionList.map((entry) => entry.topic), 'partitionList');
    try {
      return new AssignedSource(this.config, this.options.groupId, partitionList);
    } catch (error) {
      throw toKafkaConfigurationError(error, 'KafkaConsumer_init');
    }
  }
}
