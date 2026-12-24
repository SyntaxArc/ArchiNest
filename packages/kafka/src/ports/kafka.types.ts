import type { BaseError } from '@archinest/core';

export interface KafkaTopicPartition {
  topic: string;
  partition: number;
  offset?: bigint;
}

export interface KafkaTopicPartitionOffset extends KafkaTopicPartition {
  offset: bigint;
}

export interface KafkaMessage extends KafkaTopicPartitionOffset {
  key: Buffer | null;
  value: Buffer | null;
  headers: Map<string, Buffer>;
  timestamp: bigint;
  leaderEpoch: number;
}

export interface KafkaBroker {
  nodeId: number;
  host: string;
  port: number;
}

export interface KafkaPartitionMetadata {
  partition: number;
  leader: number;
  replicas: number[];
  isr: number[];
}

export interface KafkaTopicMetadata {
  name: string;
  partitions: KafkaPartitionMetadata[];
}

export interface KafkaClusterMetadata {
  brokers: KafkaBroker[];
  controllerId: number;
  topics: Map<string, KafkaTopicMetadata>;
}

export interface CreateTopicOptions {
  numPartitions?: number;
  replicationFactor?: number;
  timeout?: number;
}

export interface ListTopicsOptions {
  topic?: string;
  timeout?: number;
}

export interface KafkaProducedMessage {
  topic: string;
  key: Buffer | null;
  value: Buffer;
  partition: number | undefined;
  offset: bigint | undefined;
}

export type KafkaDeliveryCallback = (error: BaseError | null, message: KafkaProducedMessage) => void;

export interface ProduceOptions {
  key?: string | Buffer;
  onDelivery?: KafkaDeliveryCallback;
}

export type KafkaRebalanceCallback = (partitions: KafkaTopicPartition[]) => void | Promise<void>;

export type KafkaCommitCallback = (error: BaseError | null, partitions: KafkaTopicPartitionOffset[]) => void;

export interface KafkaConsumerOptions {
  groupId: string;
  topicList?: string[];
  partitionList?: KafkaTopicPartition[];
  onCommit?: KafkaCommitCallback;
}

export interface KafkaProducerOptions {
  topicName: string;
}

export interface SubscribeCallbacks {
  onAssign?: KafkaRebalanceCallback;
  onRevoke?: KafkaRebalanceCallback;
}
