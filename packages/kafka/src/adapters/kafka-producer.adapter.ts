import { Logger } from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import { Producer } from '@platformatic/kafka';
import type { ProduceResult } from '@platformatic/kafka';
import { BaseConfig, FailedPreconditionError, InvalidArgumentError, ResourceExhaustedError, UnavailableError } from '@archinest/core';
import type { BaseError, KafkaConfigSection } from '@archinest/core';
import { KafkaProducerPort } from '../ports/kafka-producer.port.js';
import type { KafkaClusterMetadata, KafkaProducedMessage, ListTopicsOptions, ProduceOptions } from '../ports/kafka.types.js';
import { deliveryTimeoutMs, producerOptions, retryBackoffMs, transactionTimeoutMs } from '../internal/client-options.js';
import { whenCoordinatorReady } from '../internal/coordinator-wait.js';
import { withDeadline } from '../internal/deadline.js';
import { isWithoutOngoingTransaction, toKafkaConfigurationError, toKafkaError } from '../internal/error-mapping.js';
import { KafkaAdminAdapter } from './kafka-admin.adapter.js';

const QUEUE_WAIT_MS = 1000;

type Transaction = Awaited<ReturnType<Producer<Buffer, Buffer, Buffer, Buffer>['beginTransaction']>>;

export class KafkaProducerAdapter extends KafkaProducerPort implements OnModuleDestroy {
  private readonly logger = new Logger(KafkaProducerAdapter.name);
  private readonly producer: Producer<Buffer, Buffer, Buffer, Buffer>;
  private readonly pending = new Set<Promise<void>>();
  private transaction: Transaction | undefined;
  private producedInTransaction = false;
  private transactionFailure: BaseError | undefined;
  private lister: KafkaAdminAdapter | undefined;
  private closed = false;

  constructor(
    private readonly topicName: string,
    private readonly config: KafkaConfigSection = BaseConfig.globalConfig().KAFKA,
  ) {
    super();
    try {
      this.producer = new Producer(producerOptions(config));
    } catch (error) {
      throw toKafkaConfigurationError(error, 'KafkaProducer_init');
    }
  }

  async produce(message: string | Buffer, options: ProduceOptions = {}): Promise<void> {
    this.requireOpen();
    await this.reserveSlot();
    const produced: KafkaProducedMessage = {
      topic: this.topicName,
      key: options.key === undefined ? null : Buffer.from(options.key),
      value: Buffer.from(message),
      partition: undefined,
      offset: undefined,
    };
    const transaction = this.transaction;
    const delivery = this.deliver(produced).then(
      (result) => {
        const [written] = result.offsets ?? [];
        this.report(options, null, { ...produced, partition: written?.partition, offset: written?.offset });
      },
      (error: unknown) => {
        const mapped = toKafkaError(error, 'produce');
        if (transaction !== undefined && transaction === this.transaction) this.transactionFailure = mapped;
        this.report(options, mapped, produced);
      },
    );
    this.pending.add(delivery);
    void delivery.finally(() => this.pending.delete(delivery));
  }

  async flush(timeout?: number): Promise<void> {
    const drained = Promise.all(this.pending).then(() => undefined);
    if (timeout === undefined) return drained;
    return withDeadline(drained, timeout * 1000);
  }

  async beginTransaction(): Promise<void> {
    this.requireTransactional('beginTransaction');
    this.requireOpen();
    try {
      this.transaction = await whenCoordinatorReady(() => this.openTransaction(), {
        timeoutMs: this.config.REQUEST_TIMEOUT_MS,
        backoffMs: retryBackoffMs(this.config),
        abandoned: () => this.closed,
      });
      this.producedInTransaction = false;
      this.transactionFailure = undefined;
    } catch (error) {
      throw toKafkaError(error, 'beginTransaction');
    }
  }

  async commitTransaction(timeout?: number): Promise<void> {
    await this.endTransaction('commitTransaction', (transaction) => this.complete(transaction), timeout);
  }

  async abortTransaction(timeout?: number): Promise<void> {
    await this.endTransaction('abortTransaction', (transaction) => this.abandon(transaction), timeout);
  }

  async validateHealthiness(): Promise<void> {
    try {
      await this.listTopics();
    } catch (error) {
      throw new UnavailableError({ resourceType: 'Kafka' }, { cause: error });
    }
  }

  async listTopics(options: ListTopicsOptions = {}): Promise<KafkaClusterMetadata> {
    this.requireOpen();
    this.lister ??= new KafkaAdminAdapter(this.config);
    return this.lister.listTopics(options);
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    const timeout = deliveryTimeoutMs(this.config);
    try {
      await withDeadline(Promise.all(this.pending), timeout);
    } catch {
      this.logger.error(`${this.pending.size} messages were not delivered before the producer was closed and are lost`);
    }
    try {
      if (this.transaction !== undefined) await this.abandon(this.transaction).catch(() => undefined);
      await this.lister?.close();
      await withDeadline(this.producer.close(true), timeout);
    } catch (error) {
      throw toKafkaError(error, 'close');
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.close();
  }

  private async openTransaction(): Promise<Transaction> {
    const before = this.producer.transaction;
    try {
      return await this.producer.beginTransaction();
    } catch (error) {
      if (before === undefined) await this.producer.transaction?.cancel();
      throw error;
    }
  }

  private async complete(transaction: Transaction): Promise<void> {
    if (this.transactionFailure !== undefined) throw this.transactionFailure;
    if (!this.producedInTransaction) return transaction.cancel();
    await transaction.commit();
  }

  private async abandon(transaction: Transaction): Promise<void> {
    if (!this.producedInTransaction) return transaction.cancel();
    try {
      await transaction.abort();
    } catch (error) {
      if (!isWithoutOngoingTransaction(error)) throw error;
      await transaction.cancel();
    }
  }

  private deliver(message: KafkaProducedMessage): Promise<ProduceResult> {
    const messages = [
      { topic: message.topic, value: message.value, ...(message.key === null ? {} : { key: message.key }) },
    ];
    const target = this.transaction ?? this.producer;
    if (this.transaction !== undefined) this.producedInTransaction = true;
    return withDeadline(target.send({ messages }), deliveryTimeoutMs(this.config));
  }

  private report(options: ProduceOptions, error: BaseError | null, message: KafkaProducedMessage): void {
    if (error !== null) {
      this.logger.error(
        `Message delivery failed: ${error.message} (topic=${message.topic}, key_length=${message.key?.length ?? 0})`,
      );
    }
    try {
      options.onDelivery?.(error, message);
    } catch (failure) {
      this.logger.error('The onDelivery callback raised an exception', failure instanceof Error ? failure.stack : undefined);
    }
  }

  private async reserveSlot(): Promise<void> {
    const limit = this.config.QUEUE_BUFFERING_MAX_MESSAGES;
    if (limit === 0 || this.pending.size < limit) return;
    try {
      await withDeadline(Promise.race(this.pending), QUEUE_WAIT_MS);
    } catch (error) {
      throw new ResourceExhaustedError({ resourceType: 'producer_queue' }, { cause: error });
    }
    await this.reserveSlot();
  }

  private requireOpen(): void {
    if (this.closed) throw new FailedPreconditionError({ precondition: 'the producer is closed' });
  }

  private requireTransactional(operation: string): void {
    if (this.config.TRANSACTIONAL_ID === '') {
      throw new InvalidArgumentError({ argumentName: operation, reason: 'TRANSACTIONAL_ID must be configured to use transactions' });
    }
  }

  private async endTransaction(
    operation: string,
    finish: (transaction: Transaction) => Promise<void>,
    timeout: number | undefined,
  ): Promise<void> {
    this.requireTransactional(operation);
    const transaction = this.transaction;
    if (transaction === undefined) throw new FailedPreconditionError({ precondition: 'no transaction is open' });
    const budget = timeout === undefined ? Math.min(this.config.REQUEST_TIMEOUT_MS, transactionTimeoutMs(this.config)) : timeout * 1000;
    try {
      await withDeadline(
        Promise.all(this.pending).then(() => finish(transaction)),
        budget,
      );
      this.transaction = undefined;
    } catch (error) {
      throw toKafkaError(error, operation);
    }
  }
}
