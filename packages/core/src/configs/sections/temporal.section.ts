import { defineOptionalBoolean, defineOptionalNumber, hideFields } from './section-fields.js';

export type TemporalGrpcCompression = '' | 'gzip' | 'none';
export type TemporalCoreLogLevel = '' | 'ERROR' | 'WARN' | 'INFO' | 'DEBUG' | 'TRACE';

const COMPRESSIONS: readonly string[] = ['', 'gzip', 'none'];
const LOG_LEVELS: readonly string[] = ['', 'ERROR', 'WARN', 'INFO', 'DEBUG', 'TRACE'];

export class TemporalTlsConfigSection {
  declare IS_ENABLED: boolean | undefined;
  CA_CERT = '';
  CLIENT_CERT = '';
  CLIENT_KEY = '';
  SERVER_NAME = '';

  constructor() {
    defineOptionalBoolean(this, 'IS_ENABLED');
  }
}

export class TemporalWorkerConfigSection {
  GRACEFUL_SHUTDOWN_SECONDS = 30;
  MAX_CACHED_WORKFLOWS = 1000;
  DEBUG_MODE = false;
  declare MAX_CONCURRENT_LOCAL_ACTIVITIES: number | undefined;
  DISABLE_EAGER_ACTIVITY_EXECUTION = false;
  declare MAX_EAGER_ACTIVITY_RESERVATIONS: number | undefined;
  POLLER_AUTOSCALING = false;
  declare MAX_ACTIVITIES_PER_SECOND: number | undefined;
  declare MAX_TASK_QUEUE_ACTIVITIES_PER_SECOND: number | undefined;

  constructor() {
    defineOptionalNumber(this, 'MAX_CONCURRENT_LOCAL_ACTIVITIES');
    defineOptionalNumber(this, 'MAX_EAGER_ACTIVITY_RESERVATIONS');
    defineOptionalNumber(this, 'MAX_ACTIVITIES_PER_SECOND');
    defineOptionalNumber(this, 'MAX_TASK_QUEUE_ACTIVITIES_PER_SECOND');
  }
}

export class TemporalClientRetryConfigSection {
  MAX_RETRIES = 10;
  INITIAL_INTERVAL_MS = 100;
  MAX_INTERVAL_MS = 5000;
}

export class TemporalKeepAliveConfigSection {
  INTERVAL_MS = 30_000;
  TIMEOUT_MS = 15_000;
}

export class TemporalWorkflowConfigSection {
  declare EXECUTION_TIMEOUT: number | undefined;
  declare RUN_TIMEOUT: number | undefined;
  TASK_TIMEOUT = 30;
  RETRY_ENABLED = false;

  constructor() {
    defineOptionalNumber(this, 'EXECUTION_TIMEOUT');
    defineOptionalNumber(this, 'RUN_TIMEOUT');
  }
}

export class TemporalActivityConfigSection {
  START_TO_CLOSE_TIMEOUT = 30;
  declare HEARTBEAT_TIMEOUT: number | undefined;

  constructor() {
    defineOptionalNumber(this, 'HEARTBEAT_TIMEOUT');
  }
}

export class TemporalRetryConfigSection {
  MAXIMUM_ATTEMPTS = 3;
  BACKOFF_COEFFICIENT = 2;
  MAXIMUM_INTERVAL = 60;
  INITIAL_INTERVAL = 1;
  NON_RETRYABLE_ERROR_TYPES: string[] = [];
}

export class TemporalConfigSection {
  HOST = 'localhost';
  PORT = 7233;
  NAMESPACE = 'default';
  TASK_QUEUE = 'task-queue';
  ENABLE_METRICS = false;
  METRICS_PULL_PORT = 8201;
  METRICS_GLOBAL_TAGS: Record<string, string> = {};
  SDK_CORE_LOG_LEVEL: TemporalCoreLogLevel = '';
  CLIENT_IDENTITY = '';
  API_KEY = '';
  LAZY_CONNECT = false;
  RPC_METADATA: Record<string, string> = {};
  declare CONNECT_TIMEOUT: number | undefined;
  GRPC_COMPRESSION: TemporalGrpcCompression = '';
  declare PAYLOADS_WARN_SIZE: number | undefined;
  declare MEMO_WARN_SIZE: number | undefined;
  TLS = new TemporalTlsConfigSection();
  WORKER = new TemporalWorkerConfigSection();
  CLIENT_RETRY = new TemporalClientRetryConfigSection();
  KEEP_ALIVE = new TemporalKeepAliveConfigSection();
  WORKFLOW = new TemporalWorkflowConfigSection();
  ACTIVITY = new TemporalActivityConfigSection();
  RETRY = new TemporalRetryConfigSection();

  constructor() {
    for (const field of ['CONNECT_TIMEOUT', 'PAYLOADS_WARN_SIZE', 'MEMO_WARN_SIZE'] as const) defineOptionalNumber(this, field);
    hideFields(this, ['API_KEY', 'RPC_METADATA']);
  }

  validate(): string[] {
    const issues: string[] = [];
    const integers: [string, number | undefined, number][] = [
      ['PORT', this.PORT, 1],
      ['METRICS_PULL_PORT', this.METRICS_PULL_PORT, 1],
      ['PAYLOADS_WARN_SIZE', this.PAYLOADS_WARN_SIZE, 1],
      ['MEMO_WARN_SIZE', this.MEMO_WARN_SIZE, 1],
      ['WORKER__GRACEFUL_SHUTDOWN_SECONDS', this.WORKER.GRACEFUL_SHUTDOWN_SECONDS, 0],
      ['WORKER__MAX_CACHED_WORKFLOWS', this.WORKER.MAX_CACHED_WORKFLOWS, 0],
      ['WORKER__MAX_CONCURRENT_LOCAL_ACTIVITIES', this.WORKER.MAX_CONCURRENT_LOCAL_ACTIVITIES, 1],
      ['WORKER__MAX_EAGER_ACTIVITY_RESERVATIONS', this.WORKER.MAX_EAGER_ACTIVITY_RESERVATIONS, 1],
      ['CLIENT_RETRY__MAX_RETRIES', this.CLIENT_RETRY.MAX_RETRIES, 0],
      ['CLIENT_RETRY__INITIAL_INTERVAL_MS', this.CLIENT_RETRY.INITIAL_INTERVAL_MS, 1],
      ['CLIENT_RETRY__MAX_INTERVAL_MS', this.CLIENT_RETRY.MAX_INTERVAL_MS, 1],
      ['KEEP_ALIVE__INTERVAL_MS', this.KEEP_ALIVE.INTERVAL_MS, 1],
      ['KEEP_ALIVE__TIMEOUT_MS', this.KEEP_ALIVE.TIMEOUT_MS, 1],
      ['WORKFLOW__EXECUTION_TIMEOUT', this.WORKFLOW.EXECUTION_TIMEOUT, 1],
      ['WORKFLOW__RUN_TIMEOUT', this.WORKFLOW.RUN_TIMEOUT, 1],
      ['WORKFLOW__TASK_TIMEOUT', this.WORKFLOW.TASK_TIMEOUT, 1],
      ['ACTIVITY__START_TO_CLOSE_TIMEOUT', this.ACTIVITY.START_TO_CLOSE_TIMEOUT, 1],
      ['ACTIVITY__HEARTBEAT_TIMEOUT', this.ACTIVITY.HEARTBEAT_TIMEOUT, 1],
      ['RETRY__MAXIMUM_ATTEMPTS', this.RETRY.MAXIMUM_ATTEMPTS, 1],
      ['RETRY__MAXIMUM_INTERVAL', this.RETRY.MAXIMUM_INTERVAL, 1],
      ['RETRY__INITIAL_INTERVAL', this.RETRY.INITIAL_INTERVAL, 1],
    ];
    for (const [name, value, minimum] of integers) {
      if (value === undefined || (Number.isInteger(value) && value >= minimum)) continue;
      issues.push(`TEMPORAL__${name} must be an integer of at least ${minimum}`);
    }
    if (this.PORT > 65_535) issues.push('TEMPORAL__PORT must be at most 65535');
    for (const name of ['MAX_ACTIVITIES_PER_SECOND', 'MAX_TASK_QUEUE_ACTIVITIES_PER_SECOND'] as const) {
      const value = this.WORKER[name];
      if (value !== undefined && !(value > 0)) issues.push(`TEMPORAL__WORKER__${name} must be above 0`);
    }
    if (this.CONNECT_TIMEOUT !== undefined && !(this.CONNECT_TIMEOUT > 0)) issues.push('TEMPORAL__CONNECT_TIMEOUT must be above 0');
    if (!(this.RETRY.BACKOFF_COEFFICIENT >= 1)) issues.push('TEMPORAL__RETRY__BACKOFF_COEFFICIENT must be at least 1');
    if (this.KEEP_ALIVE.TIMEOUT_MS >= this.KEEP_ALIVE.INTERVAL_MS) {
      issues.push('TEMPORAL__KEEP_ALIVE__TIMEOUT_MS must be below INTERVAL_MS');
    }
    const { RUN_TIMEOUT, EXECUTION_TIMEOUT } = this.WORKFLOW;
    if (RUN_TIMEOUT !== undefined && EXECUTION_TIMEOUT !== undefined && RUN_TIMEOUT > EXECUTION_TIMEOUT) {
      issues.push('TEMPORAL__WORKFLOW__RUN_TIMEOUT must not exceed EXECUTION_TIMEOUT');
    }
    if ((this.TLS.CLIENT_CERT === '') !== (this.TLS.CLIENT_KEY === '')) {
      issues.push('TEMPORAL__TLS__CLIENT_CERT and CLIENT_KEY must be set together');
    }
    if (Object.entries(this.RPC_METADATA).some(([key, value]) => key === '' || value === '')) {
      issues.push('TEMPORAL__RPC_METADATA must not hold empty keys or values');
    }
    if (!COMPRESSIONS.includes(this.GRPC_COMPRESSION)) issues.push('TEMPORAL__GRPC_COMPRESSION must be gzip or none');
    if (!LOG_LEVELS.includes(this.SDK_CORE_LOG_LEVEL)) {
      issues.push('TEMPORAL__SDK_CORE_LOG_LEVEL must be ERROR, WARN, INFO, DEBUG or TRACE');
    }
    return issues;
  }
}
