import { readFileSync } from 'node:fs';
import type { ConnectionOptions as TlsOptions } from 'node:tls';
import { Logger } from '@nestjs/common';
import type { BaseOptions, ConsumerOptions, ProducerOptions, SASLOptions } from '@platformatic/kafka';
import { ConfigurationError } from '@archinest/core';
import type { KafkaConfigSection } from '@archinest/core';
import { backoffDelay } from './coordinator-wait.js';
import { consistentRandomPartitioner } from './partitioner.js';
import { rangeAssigner } from './range-assigner.js';

const DEFAULT_RETRY_BACKOFF_MS = 100;
const DEFAULT_TRANSACTION_TIMEOUT_MS = 60_000;
const SUPPORTED_MECHANISMS = ['PLAIN', 'SCRAM-SHA-256', 'SCRAM-SHA-512', 'OAUTHBEARER', 'GSSAPI'] as const;

type Mechanism = (typeof SUPPORTED_MECHANISMS)[number];

export function assertValidConfig(config: KafkaConfigSection): void {
  const issues = config.validate();
  if (issues.length > 0) throw new ConfigurationError({ operation: 'kafka_validate', issues });
}

function securityWarnings(config: KafkaConfigSection): void {
  const logger = new Logger('Kafka');
  const sasl = config.SECURITY_PROTOCOL.startsWith('SASL');
  if (config.SECURITY_PROTOCOL === 'SASL_PLAINTEXT' && config.SASL.MECHANISM === 'PLAIN') {
    logger.warn('SASL PLAIN over SASL_PLAINTEXT sends the username and password unencrypted; use SASL_SSL.');
  }
  if (!sasl && (config.SASL.USERNAME !== '' || config.SASL.PASSWORD !== '' || config.SASL.MECHANISM !== '')) {
    logger.warn(
      `SASL credentials or a SASL mechanism are set but SECURITY_PROTOCOL is ${config.SECURITY_PROTOCOL}; they are ignored.`,
    );
  }
  if (config.SSL.ENDPOINT_IDENTIFICATION_ALGORITHM === 'none') {
    logger.warn('Kafka broker hostname verification is disabled; broker certificates are not checked against their hostname.');
  }
}

function tlsOptions(config: KafkaConfigSection): TlsOptions | undefined {
  if (config.SECURITY_PROTOCOL !== 'SSL' && config.SECURITY_PROTOCOL !== 'SASL_SSL') return undefined;
  const { CA_FILE, CERT_FILE, KEY_FILE, ENDPOINT_IDENTIFICATION_ALGORITHM } = config.SSL;
  const options: TlsOptions = {};
  try {
    if (CA_FILE !== '') options.ca = readFileSync(CA_FILE);
    if (CERT_FILE !== '') options.cert = readFileSync(CERT_FILE);
    if (KEY_FILE !== '') options.key = readFileSync(KEY_FILE);
  } catch (error) {
    throw new ConfigurationError({ operation: 'kafka_validate', reason: 'unreadable_ssl_file' }, { cause: error });
  }
  if (ENDPOINT_IDENTIFICATION_ALGORITHM === 'none') options.checkServerIdentity = () => undefined;
  return options;
}

function saslOptions(config: KafkaConfigSection): SASLOptions | undefined {
  if (!config.SECURITY_PROTOCOL.startsWith('SASL')) return undefined;
  const { MECHANISM, USERNAME, PASSWORD } = config.SASL;
  if (!(SUPPORTED_MECHANISMS as readonly string[]).includes(MECHANISM)) {
    throw new ConfigurationError({ operation: 'kafka_validate', reason: 'unknown_sasl_mechanism' });
  }
  return {
    mechanism: MECHANISM as Mechanism,
    ...(USERNAME === '' ? {} : { username: USERNAME }),
    ...(PASSWORD === '' ? {} : { password: PASSWORD }),
  };
}

export function baseOptions(config: KafkaConfigSection): BaseOptions {
  assertValidConfig(config);
  securityWarnings(config);
  const tls = tlsOptions(config);
  const sasl = saslOptions(config);
  return {
    clientId: config.CLIENT_ID,
    bootstrapBrokers: [...config.BROKERS_LIST],
    connectionsMaxIdle: config.CONNECTIONS_MAX_IDLE_MS,
    requestTimeout: config.SOCKET_TIMEOUT_MS ?? config.REQUEST_TIMEOUT_MS,
    retries: config.RETRIES,
    retryDelay: (_client, _operation, attempt) => retryDelayMs(config, attempt),
    maxInflights: config.MAX_IN_FLIGHT_REQUESTS,
    ...(tls === undefined ? {} : { tls }),
    ...(sasl === undefined ? {} : { sasl }),
  };
}

export function retryBackoffMs(config: KafkaConfigSection): number {
  return config.RETRY_BACKOFF_MS ?? DEFAULT_RETRY_BACKOFF_MS;
}

function retryDelayMs(config: KafkaConfigSection, attempt: number): number {
  const delay = backoffDelay(retryBackoffMs(config), attempt);
  return Math.min(delay, config.RECONNECT_BACKOFF_MAX_MS ?? delay);
}

export function deliveryTimeoutMs(config: KafkaConfigSection): number {
  return config.MESSAGE_TIMEOUT_MS ?? config.DELIVERY_TIMEOUT_MS;
}

export function transactionTimeoutMs(config: KafkaConfigSection): number {
  return config.TRANSACTION_TIMEOUT_MS ?? Math.max(DEFAULT_TRANSACTION_TIMEOUT_MS, deliveryTimeoutMs(config));
}

export function producerOptions(config: KafkaConfigSection): ProducerOptions<Buffer, Buffer, Buffer, Buffer> {
  const compression = config.COMPRESSION_TYPE === '' ? 'none' : config.COMPRESSION_TYPE;
  return {
    ...baseOptions(config),
    acks: config.ACKS === 'all' ? -1 : Number(config.ACKS),
    compression,
    linger: config.LINGER_MS,
    batchMaxBytes: Math.max(1, config.BATCH_SIZE),
    idempotent: config.ENABLE_IDEMPOTENCE,
    partitioner: consistentRandomPartitioner,
    ...(config.TRANSACTIONAL_ID === ''
      ? {}
      : { transactionalId: config.TRANSACTIONAL_ID, timeout: transactionTimeoutMs(config) }),
  };
}

export function consumerOptions(config: KafkaConfigSection, groupId: string): ConsumerOptions<Buffer, Buffer, Buffer, Buffer> {
  return {
    ...baseOptions(config),
    groupId,
    sessionTimeout: config.SESSION_TIMEOUT_MS,
    heartbeatInterval: config.HEARTBEAT_INTERVAL_MS,
    rebalanceTimeout: Math.max(config.MAX_POLL_INTERVAL_MS, config.SESSION_TIMEOUT_MS),
    minBytes: config.FETCH_MIN_BYTES,
    maxBytes: config.FETCH_MAX_BYTES,
    maxBytesPerPartition: config.MAX_PARTITION_FETCH_BYTES,
    isolationLevel: config.ISOLATION_LEVEL === 'read_committed' ? 1 : 0,
    autocommit: false,
    ...(config.GROUP_INSTANCE_ID === '' ? {} : { groupInstanceId: config.GROUP_INSTANCE_ID }),
    ...(config.PARTITION_ASSIGNMENT_STRATEGY === 'range' ? { partitionAssigner: rangeAssigner } : {}),
  };
}
