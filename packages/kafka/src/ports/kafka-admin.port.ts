import type { CreateTopicOptions, KafkaClusterMetadata, ListTopicsOptions } from './kafka.types.js';

export abstract class KafkaAdminPort {
  abstract createTopic(topic: string, options?: CreateTopicOptions): Promise<void>;
  abstract deleteTopic(topics: readonly string[], options?: { timeout?: number }): Promise<void>;
  abstract listTopics(options?: ListTopicsOptions): Promise<KafkaClusterMetadata>;
  abstract close(): Promise<void>;
}
