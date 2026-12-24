import { setTimeout as sleep } from 'node:timers/promises';
import { Consumer } from '@platformatic/kafka';
import type { ClusterMetadata } from '@platformatic/kafka';
import { NotFoundError } from '@archinest/core';
import type { KafkaConfigSection } from '@archinest/core';
import type { KafkaMessage, KafkaTopicPartition } from '../ports/kafka.types.js';
import { consumerOptions } from './client-options.js';
import { protocolCodes, toKafkaError } from './error-mapping.js';
import { MessageQueue } from './message-queue.js';
import type { CommitOffset, MessageSource } from './message-source.js';
import { committedBatches } from './record-filter.js';

const MAX_FETCH_WAIT_MS = 500;
const LATEST = -1n;
const EARLIEST = -2n;

type FetchResponse = Awaited<ReturnType<Consumer['fetch']>>;
type FetchedPartition = FetchResponse['responses'][number]['partitions'][number];

interface Position {
  readonly topic: string;
  readonly partition: number;
  next: bigint | undefined;
  isOutOfRange: boolean;
}

export class AssignedSource implements MessageSource {
  private readonly queue = new MessageQueue();
  private readonly consumer: Consumer<Buffer, Buffer, Buffer, Buffer>;
  private readonly positions: Position[];

  constructor(
    private readonly config: KafkaConfigSection,
    groupId: string,
    partitions: readonly KafkaTopicPartition[],
  ) {
    this.consumer = new Consumer(consumerOptions(config, groupId));
    this.consumer.generationId = -1;
    this.consumer.memberId = '';
    this.consumer.topics.trackAll(...new Set(partitions.map((entry) => entry.topic)));
    this.positions = partitions.map(({ topic, partition, offset }) => ({ topic, partition, next: offset, isOutOfRange: false }));
  }

  async take(count: number, timeoutMs: number): Promise<KafkaMessage[]> {
    const deadline = Date.now() + timeoutMs;
    try {
      while (this.queue.size < count) {
        const remaining = deadline - Date.now();
        const before = this.queue.size;
        await this.fetch(Math.max(0, Math.min(MAX_FETCH_WAIT_MS, remaining)));
        if (Date.now() >= deadline) break;
        if (this.queue.size === before) await sleep(Math.min(50, deadline - Date.now()));
      }
    } catch (error) {
      throw toKafkaError(error, 'poll');
    }
    return this.queue.take(count);
  }

  async commit(offsets: readonly CommitOffset[]): Promise<void> {
    await this.consumer.commit({
      offsets: offsets.map(({ topic, partition, offset, leaderEpoch }) => ({ topic, partition, offset, leaderEpoch })),
    });
  }

  async close(): Promise<void> {
    await this.consumer.close(true);
  }

  private async fetch(maxWaitTime: number): Promise<void> {
    const topics = [...new Set(this.positions.map((position) => position.topic))];
    const metadata = await this.consumer.metadata({ topics });
    await this.resolvePositions(topics);
    for (const position of this.positions) await this.fetchOrReset(metadata, position, maxWaitTime);
  }

  private async fetchOrReset(metadata: ClusterMetadata, position: Position, maxWaitTime: number): Promise<void> {
    try {
      await this.fetchPartition(metadata, position, maxWaitTime);
    } catch (error) {
      if (!protocolCodes(error).includes('OFFSET_OUT_OF_RANGE')) throw error;
      position.next = undefined;
      position.isOutOfRange = true;
    }
  }

  private async fetchPartition(metadata: ClusterMetadata, position: Position, maxWaitTime: number): Promise<void> {
    const topic = metadata.topics.get(position.topic);
    const partition = topic?.partitions[position.partition];
    if (topic === undefined || partition === undefined) throw new NotFoundError({ resourceType: 'partition' });
    const response = await this.consumer.fetch({
      node: partition.leader,
      maxWaitTime,
      topics: [
        {
          topicId: topic.id,
          partitions: [
            {
              partition: position.partition,
              currentLeaderEpoch: -1,
              fetchOffset: position.next ?? 0n,
              lastFetchedEpoch: -1,
              partitionMaxBytes: this.config.MAX_PARTITION_FETCH_BYTES,
            },
          ],
        },
      ],
    });
    for (const answer of response.responses.flatMap((entry) => entry.partitions)) this.collect(position, answer);
  }

  private collect(position: Position, answer: FetchedPartition): void {
    const start = position.next ?? 0n;
    const batches = answer.records ?? [];
    const readCommitted = this.config.ISOLATION_LEVEL === 'read_committed';
    for (const batch of committedBatches(batches, answer.abortedTransactions ?? [], readCommitted)) {
      for (const record of batch.records) {
        const offset = batch.firstOffset + BigInt(record.offsetDelta);
        if (offset < start) continue;
        this.queue.push({
          topic: position.topic,
          partition: position.partition,
          offset,
          leaderEpoch: batch.partitionLeaderEpoch,
          key: record.key ?? null,
          value: record.value ?? null,
          headers: new Map(record.headers.flatMap(([name, value]) => (name && value ? [[name.toString(), value]] : []))),
          timestamp: batch.firstTimestamp + record.timestampDelta,
        });
      }
    }
    const last = batches.at(-1);
    if (last !== undefined) position.next = last.firstOffset + BigInt(last.lastOffsetDelta) + 1n;
  }

  private async resolvePositions(topics: string[]): Promise<void> {
    const unresolved = this.positions.filter((position) => position.next === undefined);
    if (unresolved.length === 0) return;
    const committed = await this.consumer.listCommittedOffsets({
      topics: topics.map((topic) => ({
        topic,
        partitions: unresolved.filter((position) => position.topic === topic).map((position) => position.partition),
      })),
    });
    const timestamp = this.config.AUTO_OFFSET_RESET === 'latest' ? LATEST : EARLIEST;
    const reset = await this.consumer.listOffsets({ topics, timestamp });
    for (const position of unresolved) {
      const stored = committed.get(position.topic)?.[position.partition];
      const hasStored = !position.isOutOfRange && stored !== undefined && stored >= 0n;
      if (!hasStored && this.config.AUTO_OFFSET_RESET === 'none') {
        throw new NotFoundError({ resourceType: 'offset', topic: position.topic, partition: position.partition });
      }
      position.next = hasStored ? stored : reset.get(position.topic)?.[position.partition];
      position.isOutOfRange = false;
    }
  }
}
