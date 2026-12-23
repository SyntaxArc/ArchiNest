import type { KafkaMessage, KafkaTopicPartition, KafkaTopicPartitionOffset, SubscribeCallbacks } from './kafka.types.js';

export abstract class KafkaConsumerPort {
  abstract batchConsume(messagesNumber?: number, timeout?: number): Promise<KafkaMessage[]>;
  abstract poll(timeout?: number): Promise<KafkaMessage | undefined>;
  abstract commit(message?: KafkaMessage, asynchronous?: boolean): Promise<KafkaTopicPartitionOffset[] | undefined>;
  abstract subscribe(topicList: readonly string[], callbacks?: SubscribeCallbacks): Promise<void>;
  abstract assign(partitionList: readonly KafkaTopicPartition[]): Promise<void>;
  abstract close(): Promise<void>;
}
