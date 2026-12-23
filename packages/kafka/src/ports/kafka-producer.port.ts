import type { KafkaClusterMetadata, ListTopicsOptions, ProduceOptions } from './kafka.types.js';

export abstract class KafkaProducerPort {
  abstract produce(message: string | Buffer, options?: ProduceOptions): Promise<void>;
  abstract flush(timeout?: number): Promise<void>;
  abstract beginTransaction(): Promise<void>;
  abstract commitTransaction(timeout?: number): Promise<void>;
  abstract abortTransaction(timeout?: number): Promise<void>;
  abstract validateHealthiness(): Promise<void>;
  abstract listTopics(options?: ListTopicsOptions): Promise<KafkaClusterMetadata>;
  abstract close(): Promise<void>;
}
