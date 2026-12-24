import { atLeast, defineNormalized, defineOptionalBoolean, defineOptionalNumber, hideFields } from './section-fields.js';

export type KafkaSecurityProtocol = 'PLAINTEXT' | 'SSL' | 'SASL_PLAINTEXT' | 'SASL_SSL';
export type KafkaCompressionType = '' | 'none' | 'gzip' | 'snappy' | 'lz4' | 'zstd';

const SECURITY_PROTOCOLS: readonly string[] = ['PLAINTEXT', 'SSL', 'SASL_PLAINTEXT', 'SASL_SSL'];
const MECHANISMS_WITH_CREDENTIALS: readonly string[] = ['PLAIN', 'SCRAM-SHA-256', 'SCRAM-SHA-512'];
const MINIMUMS = {
  FETCH_MIN_BYTES: 1,
  SESSION_TIMEOUT_MS: 1000,
  HEARTBEAT_INTERVAL_MS: 100,
  REQUEST_TIMEOUT_MS: 1000,
  DELIVERY_TIMEOUT_MS: 1000,
  LINGER_MS: 0,
  BATCH_SIZE: 1,
  MAX_IN_FLIGHT_REQUESTS: 1,
  RETRIES: 0,
  LIST_TOPICS_TIMEOUT_MS: 1000,
  CONNECTIONS_MAX_IDLE_MS: 0,
  SOCKET_TIMEOUT_MS: 10,
  RETRY_BACKOFF_MS: 1,
  MESSAGE_TIMEOUT_MS: 1,
  TRANSACTION_TIMEOUT_MS: 1000,
  MAX_POLL_INTERVAL_MS: 1000,
  FETCH_MAX_BYTES: 1,
  MAX_PARTITION_FETCH_BYTES: 1,
  QUEUE_BUFFERING_MAX_MESSAGES: 0,
  RECONNECT_BACKOFF_MAX_MS: 0,
};
const upper = (value: string): string => value.trim().toUpperCase();

export class KafkaSaslConfigSection {
  MECHANISM = '';
  USERNAME = '';
  PASSWORD = '';

  constructor() {
    hideFields(this, ['PASSWORD']);
    defineNormalized(this, 'MECHANISM', upper);
  }
}

export class KafkaSslConfigSection {
  CA_FILE = '';
  CERT_FILE = '';
  KEY_FILE = '';
  ENDPOINT_IDENTIFICATION_ALGORITHM: 'https' | 'none' = 'https';
}

export class KafkaConfigSection {
  BROKERS_LIST: string[] = ['localhost:9092'];
  SECURITY_PROTOCOL: KafkaSecurityProtocol = 'PLAINTEXT';
  ACKS: '0' | '1' | 'all' = 'all';
  AUTO_OFFSET_RESET: 'earliest' | 'latest' | 'none' = 'earliest';
  ENABLE_AUTO_COMMIT = false;
  FETCH_MIN_BYTES = 1;
  SESSION_TIMEOUT_MS = 10_000;
  HEARTBEAT_INTERVAL_MS = 3000;
  REQUEST_TIMEOUT_MS = 30_000;
  DELIVERY_TIMEOUT_MS = 120_000;
  COMPRESSION_TYPE: KafkaCompressionType = '';
  LINGER_MS = 0;
  BATCH_SIZE = 16_384;
  MAX_IN_FLIGHT_REQUESTS = 5;
  RETRIES = 5;
  LIST_TOPICS_TIMEOUT_MS = 5000;
  CLIENT_ID = 'kafka-client';
  CONNECTIONS_MAX_IDLE_MS = 540_000;
  SOCKET_TIMEOUT_MS: number | undefined = undefined;
  RETRY_BACKOFF_MS: number | undefined = undefined;
  MESSAGE_TIMEOUT_MS: number | undefined = undefined;
  GROUP_INSTANCE_ID = '';
  ENABLE_IDEMPOTENCE = false;
  TRANSACTIONAL_ID = '';
  TRANSACTION_TIMEOUT_MS: number | undefined = undefined;
  ISOLATION_LEVEL: 'read_uncommitted' | 'read_committed' = 'read_uncommitted';
  MAX_POLL_INTERVAL_MS = 300_000;
  PARTITION_ASSIGNMENT_STRATEGY = 'range';
  FETCH_MAX_BYTES = 52_428_800;
  MAX_PARTITION_FETCH_BYTES = 1_048_576;
  QUEUE_BUFFERING_MAX_MESSAGES = 100_000;
  RECONNECT_BACKOFF_MAX_MS: number | undefined = undefined;
  ENABLE_AUTO_OFFSET_STORE: boolean | undefined = undefined;
  SASL = new KafkaSaslConfigSection();
  SSL = new KafkaSslConfigSection();

  constructor() {
    defineNormalized(this, 'SECURITY_PROTOCOL', upper);
    for (const field of [
      'SOCKET_TIMEOUT_MS',
      'RETRY_BACKOFF_MS',
      'MESSAGE_TIMEOUT_MS',
      'TRANSACTION_TIMEOUT_MS',
      'RECONNECT_BACKOFF_MAX_MS',
    ] as const) {
      defineOptionalNumber(this, field);
    }
    defineOptionalBoolean(this, 'ENABLE_AUTO_OFFSET_STORE');
  }

  validate(): string[] {
    return [
      ...atLeast('KAFKA', this, MINIMUMS),
      ...this.validateChoices(),
      ...this.validateSecurity(),
      ...this.validateConsumer(),
      ...this.validateProducer(),
    ];
  }

  private validateChoices(): string[] {
    const issues: string[] = [];
    if (this.BROKERS_LIST.length === 0) issues.push('KAFKA__BROKERS_LIST must name at least one broker');
    if (!['0', '1', 'all'].includes(this.ACKS)) issues.push('KAFKA__ACKS must be 0, 1 or all');
    if (!['earliest', 'latest', 'none'].includes(this.AUTO_OFFSET_RESET)) {
      issues.push('KAFKA__AUTO_OFFSET_RESET must be earliest, latest or none');
    }
    if (!['', 'none', 'gzip', 'snappy', 'lz4', 'zstd'].includes(this.COMPRESSION_TYPE)) {
      issues.push('KAFKA__COMPRESSION_TYPE must be none, gzip, snappy, lz4 or zstd');
    }
    if (!['read_uncommitted', 'read_committed'].includes(this.ISOLATION_LEVEL)) {
      issues.push('KAFKA__ISOLATION_LEVEL must be read_uncommitted or read_committed');
    }
    if (!['range', 'roundrobin'].includes(this.PARTITION_ASSIGNMENT_STRATEGY)) {
      issues.push('KAFKA__PARTITION_ASSIGNMENT_STRATEGY must be range or roundrobin');
    }
    if (!['https', 'none'].includes(this.SSL.ENDPOINT_IDENTIFICATION_ALGORITHM)) {
      issues.push('KAFKA__SSL__ENDPOINT_IDENTIFICATION_ALGORITHM must be https or none');
    }
    return issues;
  }

  private validateSecurity(): string[] {
    if (!SECURITY_PROTOCOLS.includes(this.SECURITY_PROTOCOL)) {
      return ['KAFKA__SECURITY_PROTOCOL is not a known security protocol'];
    }
    if (!this.SECURITY_PROTOCOL.startsWith('SASL')) return [];
    const { MECHANISM, USERNAME, PASSWORD } = this.SASL;
    const incomplete = MECHANISM === '' || (MECHANISMS_WITH_CREDENTIALS.includes(MECHANISM) && (USERNAME === '' || PASSWORD === ''));
    return incomplete ? ['KAFKA__SASL authentication is incomplete'] : [];
  }

  private validateConsumer(): string[] {
    const issues: string[] = [];
    if (this.ENABLE_AUTO_COMMIT && this.AUTO_OFFSET_RESET === 'none') {
      issues.push('KAFKA__ENABLE_AUTO_COMMIT cannot be combined with KAFKA__AUTO_OFFSET_RESET=none');
    }
    if (this.HEARTBEAT_INTERVAL_MS >= this.SESSION_TIMEOUT_MS) {
      issues.push('KAFKA__HEARTBEAT_INTERVAL_MS must be lower than KAFKA__SESSION_TIMEOUT_MS');
    }
    return issues;
  }

  private validateProducer(): string[] {
    const issues: string[] = [];
    if (this.ENABLE_IDEMPOTENCE && this.ACKS !== 'all') issues.push('KAFKA__ENABLE_IDEMPOTENCE requires KAFKA__ACKS=all');
    if (this.TRANSACTIONAL_ID !== '' && !this.ENABLE_IDEMPOTENCE) {
      issues.push('KAFKA__TRANSACTIONAL_ID requires KAFKA__ENABLE_IDEMPOTENCE');
    }
    const delivery = this.MESSAGE_TIMEOUT_MS ?? this.DELIVERY_TIMEOUT_MS;
    if (this.TRANSACTION_TIMEOUT_MS !== undefined && delivery > this.TRANSACTION_TIMEOUT_MS) {
      issues.push('KAFKA__TRANSACTION_TIMEOUT_MS must not be lower than the delivery timeout');
    }
    return issues;
  }
}
