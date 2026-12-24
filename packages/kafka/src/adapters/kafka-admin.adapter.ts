import { Logger } from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import { Admin } from '@platformatic/kafka';
import { AlreadyExistsError, BaseConfig, NotFoundError } from '@archinest/core';
import type { KafkaConfigSection } from '@archinest/core';
import { KafkaAdminPort } from '../ports/kafka-admin.port.js';
import type { CreateTopicOptions, KafkaClusterMetadata, ListTopicsOptions } from '../ports/kafka.types.js';
import { baseOptions } from '../internal/client-options.js';
import { retryUntil, withDeadline } from '../internal/deadline.js';
import { protocolCodes, toKafkaConfigurationError, toKafkaError } from '../internal/error-mapping.js';

export class KafkaAdminAdapter extends KafkaAdminPort implements OnModuleDestroy {
  private readonly logger = new Logger(KafkaAdminAdapter.name);
  private readonly admin: Admin;
  private closed = false;

  constructor(private readonly config: KafkaConfigSection = BaseConfig.globalConfig().KAFKA) {
    super();
    try {
      this.admin = new Admin(baseOptions(config));
    } catch (error) {
      throw toKafkaConfigurationError(error, 'KafkaAdmin_init');
    }
  }

  async createTopic(topic: string, options: CreateTopicOptions = {}): Promise<void> {
    const { numPartitions = 3, replicationFactor = 1, timeout } = options;
    try {
      const creation = this.admin.createTopics({ topics: [topic], partitions: numPartitions, replicas: replicationFactor });
      await withDeadline(creation, this.adminTimeoutMs(timeout));
    } catch (error) {
      if (protocolCodes(error).includes('TOPIC_ALREADY_EXISTS')) {
        throw new AlreadyExistsError({ resourceType: `topic ${topic}` }, { cause: error });
      }
      throw toKafkaError(error, 'createTopic');
    }
  }

  async deleteTopic(topics: readonly string[], options: { timeout?: number } = {}): Promise<void> {
    try {
      await withDeadline(this.admin.deleteTopics({ topics: [...topics] }), this.adminTimeoutMs(options.timeout));
    } catch (error) {
      if (protocolCodes(error).includes('UNKNOWN_TOPIC_OR_PARTITION')) {
        throw new NotFoundError({ resourceType: `topic ${topics.join(', ')}` }, { cause: error });
      }
      throw toKafkaError(error, 'deleteTopic');
    }
    this.logger.debug(`Deleted topics: ${topics.join(', ')}`);
  }

  async listTopics(options: ListTopicsOptions = {}): Promise<KafkaClusterMetadata> {
    const timeout = options.timeout === undefined ? this.config.LIST_TOPICS_TIMEOUT_MS : options.timeout * 1000;
    try {
      return await retryUntil(() => this.metadata(options.topic), timeout);
    } catch (error) {
      throw toKafkaError(error, 'listTopics');
    }
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    try {
      await this.admin.close();
    } catch (error) {
      throw toKafkaError(error, 'close');
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.close();
  }

  private async metadata(topic: string | undefined): Promise<KafkaClusterMetadata> {
    const names = await this.admin.listTopics();
    const wanted = topic === undefined ? names : names.filter((name) => name === topic);
    const cluster = await this.admin.metadata({ topics: wanted, forceUpdate: true });
    return {
      brokers: [...cluster.brokers].map(([nodeId, broker]) => ({ nodeId, host: broker.host, port: broker.port })),
      controllerId: cluster.controllerId,
      topics: new Map(
        wanted.map((name) => {
          const partitions = cluster.topics.get(name)?.partitions ?? [];
          return [
            name,
            {
              name,
              partitions: partitions.map((entry, partition) => ({
                partition,
                leader: entry.leader,
                replicas: entry.replicas,
                isr: entry.isr,
              })),
            },
          ];
        }),
      ),
    };
  }

  private adminTimeoutMs(timeout: number | undefined): number {
    return timeout === undefined ? this.config.REQUEST_TIMEOUT_MS : timeout * 1000;
  }
}
