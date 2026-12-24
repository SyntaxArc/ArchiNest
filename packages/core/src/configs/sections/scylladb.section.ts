import { atLeast, defineOptionalNumber, hideFields } from './section-fields.js';

const CONSISTENCY_LEVELS = ['ONE', 'TWO', 'THREE', 'QUORUM', 'ALL', 'LOCAL_QUORUM', 'EACH_QUORUM', 'LOCAL_ONE', 'ANY'];

export class ScyllaDBTlsConfigSection {
  IS_ENABLED = false;
  CA_FILE = '';
  CERT_FILE = '';
  KEY_FILE = '';
  VERIFY_MODE = 'CERT_REQUIRED';
  CHECK_HOSTNAME = true;
  SERVER_NAME = '';
}

export class ScyllaDBRetryConfigSection {
  POLICY = 'EXPONENTIAL_BACKOFF';
  MAX_NUM_RETRIES = 3;
  MIN_INTERVAL = 0.1;
  MAX_INTERVAL = 10;
}

export class ScyllaDBReconnectionConfigSection {
  POLICY = '';
  BASE_DELAY = 1;
  MAX_DELAY = 600;
  declare MAX_ATTEMPTS: number | undefined;

  constructor() {
    defineOptionalNumber(this, 'MAX_ATTEMPTS');
  }

  validate(): string[] {
    return atLeast('SCYLLADB__RECONNECTION', this, { MAX_ATTEMPTS: 1 });
  }
}

export class ScyllaDBSpeculativeExecutionConfigSection {
  DELAY?: number = undefined;
  MAX_ATTEMPTS = 2;

  constructor() {
    defineOptionalNumber<ScyllaDBSpeculativeExecutionConfigSection>(this, 'DELAY');
  }
}

export class ScyllaDBPreparedCacheConfigSection {
  IS_ENABLED = true;
  SIZE = 100;
  TTL_SECONDS = 3600;
}

export class ScyllaDBHeartbeatConfigSection {
  IDLE_INTERVAL?: number = undefined;

  constructor() {
    defineOptionalNumber<ScyllaDBHeartbeatConfigSection>(this, 'IDLE_INTERVAL');
  }
}

export class ScyllaDBReplicationConfigSection {
  STRATEGY = 'NetworkTopologyStrategy';
  CONFIG: Record<string, number> = { datacenter1: 1 };
}

export class ScyllaDBConfigSection {
  CONTACT_POINTS: string[] = ['127.0.0.1'];
  PORT = 9042;
  KEYSPACE = '';
  USERNAME = '';
  PASSWORD = '';
  PROTOCOL_VERSION = 4;
  CONNECT_TIMEOUT = 10;
  REQUEST_TIMEOUT = 10;
  CONSISTENCY_LEVEL = 'ONE';
  SERIAL_CONSISTENCY_LEVEL = '';
  LOCAL_DC = '';
  ADDRESS_TRANSLATION_ENABLED = false;
  HEALTH_CHECK_TIMEOUT = 5;
  ENABLE_CONNECTION_POOL_MONITORING = false;
  TLS = new ScyllaDBTlsConfigSection();
  RETRY = new ScyllaDBRetryConfigSection();
  RECONNECTION = new ScyllaDBReconnectionConfigSection();
  SPECULATIVE_EXECUTION = new ScyllaDBSpeculativeExecutionConfigSection();
  PREPARED_CACHE = new ScyllaDBPreparedCacheConfigSection();
  HEARTBEAT = new ScyllaDBHeartbeatConfigSection();
  REPLICATION = new ScyllaDBReplicationConfigSection();

  constructor() {
    hideFields<ScyllaDBConfigSection>(this, ['PASSWORD']);
  }

  validate(): string[] {
    return [...this.validateConnection(), ...this.validateTls(), ...this.validatePolicies()];
  }

  private validateConnection(): string[] {
    const issues: string[] = [];
    if (this.CONTACT_POINTS.length === 0) issues.push('SCYLLADB__CONTACT_POINTS must name at least one node');
    if (!Number.isInteger(this.PORT) || this.PORT < 1 || this.PORT > 65_535) issues.push('SCYLLADB__PORT must be between 1 and 65535');
    if ((this.USERNAME === '') !== (this.PASSWORD === '')) issues.push('SCYLLADB__USERNAME and SCYLLADB__PASSWORD must be set together');
    if (![3, 4].includes(this.PROTOCOL_VERSION)) issues.push('SCYLLADB__PROTOCOL_VERSION must be 3 or 4');
    for (const field of ['CONNECT_TIMEOUT', 'REQUEST_TIMEOUT', 'HEALTH_CHECK_TIMEOUT'] as const) {
      if (!(this[field] >= 1)) issues.push(`SCYLLADB__${field} must be at least 1`);
    }
    if (!CONSISTENCY_LEVELS.includes(this.CONSISTENCY_LEVEL)) {
      issues.push(`SCYLLADB__CONSISTENCY_LEVEL must be one of ${CONSISTENCY_LEVELS.join(', ')}`);
    }
    if (!['', 'SERIAL', 'LOCAL_SERIAL'].includes(this.SERIAL_CONSISTENCY_LEVEL)) {
      issues.push('SCYLLADB__SERIAL_CONSISTENCY_LEVEL must be SERIAL or LOCAL_SERIAL');
    }
    return issues;
  }

  private validateTls(): string[] {
    const issues: string[] = [];
    const { TLS } = this;
    if ((TLS.CERT_FILE === '') !== (TLS.KEY_FILE === '')) issues.push('SCYLLADB__TLS__CERT_FILE and SCYLLADB__TLS__KEY_FILE must be set together');
    if (!TLS.IS_ENABLED && (TLS.CA_FILE !== '' || TLS.CERT_FILE !== '')) {
      issues.push('SCYLLADB__TLS__IS_ENABLED must be true when certificate files are set');
    }
    if (!['CERT_REQUIRED', 'CERT_NONE'].includes(TLS.VERIFY_MODE)) issues.push('SCYLLADB__TLS__VERIFY_MODE must be CERT_REQUIRED or CERT_NONE');
    return issues;
  }

  private validatePolicies(): string[] {
    const issues: string[] = [];
    const { RETRY, RECONNECTION, REPLICATION, PREPARED_CACHE, SPECULATIVE_EXECUTION } = this;
    if (!['EXPONENTIAL_BACKOFF', 'FALLTHROUGH'].includes(RETRY.POLICY)) {
      issues.push('SCYLLADB__RETRY__POLICY must be EXPONENTIAL_BACKOFF or FALLTHROUGH');
    }
    if (!(RETRY.MAX_NUM_RETRIES >= 0 && RETRY.MIN_INTERVAL >= 0 && RETRY.MAX_INTERVAL >= 0)) {
      issues.push('SCYLLADB__RETRY limits must not be negative');
    }
    if (!['', 'CONSTANT', 'EXPONENTIAL'].includes(RECONNECTION.POLICY)) issues.push('SCYLLADB__RECONNECTION__POLICY must be CONSTANT or EXPONENTIAL');
    if (!(RECONNECTION.BASE_DELAY > 0 && RECONNECTION.MAX_DELAY > 0)) issues.push('SCYLLADB__RECONNECTION delays must be positive');
    if (RECONNECTION.POLICY === 'EXPONENTIAL' && RECONNECTION.BASE_DELAY > RECONNECTION.MAX_DELAY) {
      issues.push('SCYLLADB__RECONNECTION__BASE_DELAY cannot exceed SCYLLADB__RECONNECTION__MAX_DELAY');
    }
    if (SPECULATIVE_EXECUTION.DELAY !== undefined && !(SPECULATIVE_EXECUTION.DELAY > 0)) {
      issues.push('SCYLLADB__SPECULATIVE_EXECUTION__DELAY must be positive');
    }
    if (!(PREPARED_CACHE.SIZE >= 1 && PREPARED_CACHE.TTL_SECONDS >= 1)) issues.push('SCYLLADB__PREPARED_CACHE size and TTL must be at least 1');
    if (!['SimpleStrategy', 'NetworkTopologyStrategy'].includes(REPLICATION.STRATEGY)) {
      issues.push('SCYLLADB__REPLICATION__STRATEGY must be SimpleStrategy or NetworkTopologyStrategy');
    }
    if (REPLICATION.STRATEGY === 'NetworkTopologyStrategy' && Object.keys(REPLICATION.CONFIG).length === 0) {
      issues.push('SCYLLADB__REPLICATION__CONFIG is required for NetworkTopologyStrategy');
    }
    return issues;
  }
}
