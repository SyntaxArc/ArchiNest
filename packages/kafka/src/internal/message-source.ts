import type { KafkaMessage, KafkaTopicPartitionOffset } from '../ports/kafka.types.js';

export interface CommitOffset extends KafkaTopicPartitionOffset {
  leaderEpoch: number;
}

export interface MessageSource {
  take(count: number, timeoutMs: number): Promise<KafkaMessage[]>;
  commit(offsets: readonly CommitOffset[]): Promise<void>;
  close(): Promise<void>;
}
