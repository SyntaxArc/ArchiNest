export enum RedisMode {
  Standalone = 'STANDALONE',
  Sentinel = 'SENTINEL',
  Cluster = 'CLUSTER',
}

const SECRET_FIELDS = ['PASSWORD', 'SENTINEL_PASSWORD'] as const;

function isPort(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= 65535;
}

function checkNode(name: string, node: string, portRequired: boolean): string | undefined {
  const separator = node.lastIndexOf(':');
  const host = separator === -1 ? node : node.slice(0, separator);
  const port = separator === -1 ? '' : node.slice(separator + 1);
  if (host === '') return `${name} entry "${node}" has no host`;
  if (separator === -1) return portRequired ? `${name} entry "${node}" must be host:port` : undefined;
  return /^\d+$/.test(port) && isPort(Number(port)) ? undefined : `${name} entry "${node}" has an invalid port`;
}

export class RedisConfigSection {
  MODE: RedisMode = RedisMode.Standalone;

  HOST = 'localhost';
  REPLICA_HOST = '';
  PORT = 6379;
  DATABASE = 0;
  USERNAME = '';
  PASSWORD = '';
  PROTOCOL = 3;
  CLIENT_NAME = '';

  CLUSTER_NODES: string[] = [];
  CLUSTER_READ_FROM_REPLICAS = true;
  CLUSTER_TOPOLOGY_REFRESH_MIN_INTERVAL = 0;

  SENTINEL_NODES: string[] = [];
  SENTINEL_SERVICE_NAME = '';
  SENTINEL_SOCKET_TIMEOUT = 0.1;
  SENTINEL_USERNAME = '';
  SENTINEL_PASSWORD = '';

  SSL = false;
  SSL_CA_CERTS = '';
  SSL_CERTFILE = '';
  SSL_KEYFILE = '';
  SSL_CHECK_HOSTNAME = true;

  SOCKET_CONNECT_TIMEOUT = 5;
  SOCKET_TIMEOUT = 5;
  RETRY_ATTEMPTS = 0;
  RETRY_BACKOFF_BASE = 0.008;
  RETRY_BACKOFF_CAP = 0.512;
  ENABLE_OFFLINE_QUEUE = true;
  ENABLE_AUTO_PIPELINING = false;
  LAZY_CONNECT = false;

  constructor() {
    for (const field of SECRET_FIELDS) {
      Object.defineProperty(this, field, {
        value: this[field],
        writable: true,
        enumerable: false,
        configurable: true,
      });
    }
  }

  validate(): string[] {
    const issues: string[] = [];
    if (!isPort(this.PORT)) issues.push('REDIS__PORT must be an integer between 1 and 65535');
    if (!Number.isInteger(this.DATABASE) || this.DATABASE < 0) {
      issues.push('REDIS__DATABASE must be a non-negative integer');
    }
    if (this.PROTOCOL !== 2 && this.PROTOCOL !== 3) issues.push('REDIS__PROTOCOL must be 2 or 3');
    if (!Number.isInteger(this.RETRY_ATTEMPTS) || this.RETRY_ATTEMPTS < 0) {
      issues.push('REDIS__RETRY_ATTEMPTS must be a non-negative integer');
    }
    for (const field of [
      'SOCKET_CONNECT_TIMEOUT',
      'SOCKET_TIMEOUT',
      'SENTINEL_SOCKET_TIMEOUT',
      'RETRY_BACKOFF_BASE',
      'RETRY_BACKOFF_CAP',
    ] as const) {
      if (!(this[field] > 0)) issues.push(`REDIS__${field} must be greater than 0`);
    }
    if ((this.SSL_CERTFILE === '') !== (this.SSL_KEYFILE === '')) {
      issues.push('REDIS__SSL_CERTFILE and REDIS__SSL_KEYFILE must be set together');
    }
    if (!this.SSL && (this.SSL_CA_CERTS !== '' || this.SSL_CERTFILE !== '')) {
      issues.push('REDIS__SSL_CA_CERTS and REDIS__SSL_CERTFILE require REDIS__SSL=true');
    }
    issues.push(...this.validateMode());
    return issues;
  }

  private validateMode(): string[] {
    const issues: string[] = [];
    if (this.MODE === RedisMode.Cluster) {
      if (!(this.CLUSTER_TOPOLOGY_REFRESH_MIN_INTERVAL >= 0)) {
        issues.push('REDIS__CLUSTER_TOPOLOGY_REFRESH_MIN_INTERVAL must be zero or positive');
      }
      if (this.CLUSTER_NODES.length === 0) issues.push('REDIS__CLUSTER_NODES is required in CLUSTER mode');
      for (const node of this.CLUSTER_NODES) {
        const issue = checkNode('REDIS__CLUSTER_NODES', node, false);
        if (issue !== undefined) issues.push(issue);
      }
    } else if (this.MODE === RedisMode.Sentinel) {
      if (this.SENTINEL_NODES.length === 0 || this.SENTINEL_SERVICE_NAME === '') {
        issues.push('REDIS__SENTINEL_NODES and REDIS__SENTINEL_SERVICE_NAME are required in SENTINEL mode');
      }
      for (const node of this.SENTINEL_NODES) {
        const issue = checkNode('REDIS__SENTINEL_NODES', node, true);
        if (issue !== undefined) issues.push(issue);
      }
    } else if (this.MODE === RedisMode.Standalone) {
      if (this.HOST === '') issues.push('REDIS__HOST is required in STANDALONE mode');
    } else {
      issues.push(`REDIS__MODE must be one of ${Object.values(RedisMode).join(', ')}`);
    }
    return issues;
  }
}
