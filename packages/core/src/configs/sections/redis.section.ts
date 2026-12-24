import { above, atLeast, defineOptionalBoolean, defineOptionalNumber, hideFields, setTogether } from './section-fields.js';

export enum RedisMode {
  Standalone = 'STANDALONE',
  Sentinel = 'SENTINEL',
  Cluster = 'CLUSTER',
}

function isPort(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= 65535;
}

function checkNode(name: string, node: string, portRequired: boolean): string[] {
  const separator = node.lastIndexOf(':');
  const host = separator === -1 ? node : node.slice(0, separator);
  const port = separator === -1 ? '' : node.slice(separator + 1);
  if (host === '') return [`${name} entry "${node}" has no host`];
  if (separator === -1) return portRequired ? [`${name} entry "${node}" must be host:port`] : [];
  return /^\d+$/.test(port) && isPort(Number(port)) ? [] : [`${name} entry "${node}" has an invalid port`];
}

export class RedisClusterConfigSection {
  NODES: string[] = [];
  declare TOPOLOGY_REFRESH_MIN_INTERVAL: number | undefined;
  READ_FROM_REPLICAS = true;

  constructor() {
    defineOptionalNumber(this, 'TOPOLOGY_REFRESH_MIN_INTERVAL');
  }

  validate(): string[] {
    const isValid = this.TOPOLOGY_REFRESH_MIN_INTERVAL === undefined || this.TOPOLOGY_REFRESH_MIN_INTERVAL >= 0;
    return isValid ? [] : ['REDIS__CLUSTER__TOPOLOGY_REFRESH_MIN_INTERVAL must be zero or positive'];
  }
}

export class RedisSentinelConfigSection {
  NODES: string[] = [];
  SERVICE_NAME = '';
  SOCKET_TIMEOUT = 0.1;
  USERNAME = '';
  PASSWORD = '';

  constructor() {
    hideFields(this, ['PASSWORD']);
  }

  validate(): string[] {
    return above('REDIS__SENTINEL', this, ['SOCKET_TIMEOUT']);
  }
}

export class RedisTlsConfigSection {
  IS_ENABLED = false;
  CA_CERTS = '';
  CERTFILE = '';
  KEYFILE = '';
  CHECK_HOSTNAME = true;

  validate(): string[] {
    const issues = setTogether('REDIS__TLS', this, 'CERTFILE', 'KEYFILE');
    if (!this.IS_ENABLED && (this.CA_CERTS !== '' || this.CERTFILE !== '')) {
      issues.push('REDIS__TLS__CA_CERTS and REDIS__TLS__CERTFILE require REDIS__TLS__IS_ENABLED=true');
    }
    return issues;
  }
}

export class RedisRetryConfigSection {
  declare ATTEMPTS: number | undefined;
  BACKOFF_BASE = 0.008;
  BACKOFF_CAP = 0.512;
  FAIL_FAST_MISSING_SOCKET = false;
  ON_TIMEOUT = false;

  constructor() {
    defineOptionalNumber(this, 'ATTEMPTS');
  }

  validate(): string[] {
    return [...atLeast('REDIS__RETRY', this, { ATTEMPTS: 0 }), ...above('REDIS__RETRY', this, ['BACKOFF_BASE', 'BACKOFF_CAP'])];
  }
}

export class RedisConfigSection {
  MODE: RedisMode = RedisMode.Standalone;
  MASTER_HOST = 'localhost';
  SLAVE_HOST = '';
  UNIX_SOCKET_PATH = '';
  PORT = 6379;
  DATABASE = 0;
  USERNAME = '';
  PASSWORD = '';
  PROTOCOL = 3;
  HEALTH_CHECK_INTERVAL = 10;
  declare SOCKET_KEEPALIVE: boolean | undefined;
  CLIENT_NAME = '';
  SOCKET_CONNECT_TIMEOUT = 5;
  SOCKET_TIMEOUT = 5;
  ENABLE_OFFLINE_QUEUE = true;
  ENABLE_AUTO_PIPELINING = false;
  LAZY_CONNECT = false;

  CLUSTER = new RedisClusterConfigSection();
  SENTINEL = new RedisSentinelConfigSection();
  TLS = new RedisTlsConfigSection();
  RETRY = new RedisRetryConfigSection();

  constructor() {
    defineOptionalBoolean(this, 'SOCKET_KEEPALIVE');
    hideFields(this, ['PASSWORD']);
  }

  validate(): string[] {
    const issues = [
      ...atLeast('REDIS', this, { DATABASE: 0, HEALTH_CHECK_INTERVAL: 0 }),
      ...above('REDIS', this, ['SOCKET_CONNECT_TIMEOUT', 'SOCKET_TIMEOUT']),
    ];
    if (!isPort(this.PORT)) issues.push('REDIS__PORT must be an integer between 1 and 65535');
    if (this.PROTOCOL !== 2 && this.PROTOCOL !== 3) issues.push('REDIS__PROTOCOL must be 2 or 3');
    return [...issues, ...this.modeIssues(), ...this.socketIssues()];
  }

  private modeIssues(): string[] {
    switch (this.MODE) {
      case RedisMode.Cluster:
        if (this.CLUSTER.NODES.length === 0) return ['REDIS__CLUSTER__NODES is required in CLUSTER mode'];
        return this.CLUSTER.NODES.flatMap((node) => checkNode('REDIS__CLUSTER__NODES', node, false));
      case RedisMode.Sentinel: {
        const nodes = this.SENTINEL.NODES.flatMap((node) => checkNode('REDIS__SENTINEL__NODES', node, true));
        if (this.SENTINEL.NODES.length > 0 && this.SENTINEL.SERVICE_NAME !== '') return nodes;
        return ['REDIS__SENTINEL__NODES and REDIS__SENTINEL__SERVICE_NAME are required in SENTINEL mode', ...nodes];
      }
      case RedisMode.Standalone:
        return this.MASTER_HOST === '' && this.UNIX_SOCKET_PATH === '' ? ['REDIS__MASTER_HOST is required in STANDALONE mode'] : [];
      default:
        return [`REDIS__MODE must be one of ${Object.values(RedisMode).join(', ')}`];
    }
  }

  private socketIssues(): string[] {
    if (this.UNIX_SOCKET_PATH === '') {
      return this.RETRY.FAIL_FAST_MISSING_SOCKET ? ['REDIS__RETRY__FAIL_FAST_MISSING_SOCKET requires REDIS__UNIX_SOCKET_PATH'] : [];
    }
    const isPlainStandalone = this.MODE === RedisMode.Standalone && !this.TLS.IS_ENABLED && this.SLAVE_HOST === '';
    return isPlainStandalone ? [] : ['REDIS__UNIX_SOCKET_PATH requires STANDALONE mode without TLS or REDIS__SLAVE_HOST'];
  }
}
