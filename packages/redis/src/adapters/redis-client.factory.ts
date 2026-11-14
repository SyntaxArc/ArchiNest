import { readFileSync } from 'node:fs';
import { Cluster, Redis } from 'ioredis';
import type { ClusterNode, ClusterOptions, RedisOptions } from 'ioredis';
import { RedisMode } from '../config/redis.section.js';
import type { RedisConfigSection } from '../config/redis.section.js';

export interface RedisClients {
  writer: Redis | Cluster;
  reader: Redis | Cluster;
}

const SECONDS = 1000;

function optional(value: string): string | undefined {
  return value === '' ? undefined : value;
}

function parseNode(node: string, defaultPort: number): { host: string; port: number } {
  const separator = node.lastIndexOf(':');
  if (separator === -1) return { host: node, port: defaultPort };
  return { host: node.slice(0, separator), port: Number(node.slice(separator + 1)) };
}

export function buildTlsOptions(config: RedisConfigSection): NonNullable<RedisOptions['tls']> | undefined {
  if (!config.SSL) return undefined;
  const tls: NonNullable<RedisOptions['tls']> = { rejectUnauthorized: true };
  if (config.SSL_CA_CERTS !== '') tls.ca = readFileSync(config.SSL_CA_CERTS);
  if (config.SSL_CERTFILE !== '' && config.SSL_KEYFILE !== '') {
    tls.cert = readFileSync(config.SSL_CERTFILE);
    tls.key = readFileSync(config.SSL_KEYFILE);
  }
  if (!config.SSL_CHECK_HOSTNAME) tls.checkServerIdentity = () => undefined;
  return tls;
}

export function buildRetryStrategy(config: RedisConfigSection): RedisOptions['retryStrategy'] {
  if (config.RETRY_ATTEMPTS === 0) return undefined;
  const base = config.RETRY_BACKOFF_BASE * SECONDS;
  const cap = config.RETRY_BACKOFF_CAP * SECONDS;
  return (times: number) => Math.min(cap, base * 2 ** (times - 1));
}

export function buildRedisOptions(config: RedisConfigSection): RedisOptions {
  const options: RedisOptions = {
    username: optional(config.USERNAME),
    password: optional(config.PASSWORD),
    connectionName: optional(config.CLIENT_NAME),
    protocol: config.PROTOCOL as 2 | 3,
    connectTimeout: config.SOCKET_CONNECT_TIMEOUT * SECONDS,
    commandTimeout: config.SOCKET_TIMEOUT * SECONDS,
    enableOfflineQueue: config.ENABLE_OFFLINE_QUEUE,
    enableAutoPipelining: config.ENABLE_AUTO_PIPELINING,
    lazyConnect: true,
  };
  const tls = buildTlsOptions(config);
  if (tls !== undefined) options.tls = tls;
  if (config.RETRY_ATTEMPTS > 0) options.maxRetriesPerRequest = config.RETRY_ATTEMPTS;
  const retryStrategy = buildRetryStrategy(config);
  if (retryStrategy !== undefined) options.retryStrategy = retryStrategy;
  return options;
}

function createStandalone(config: RedisConfigSection): RedisClients {
  const common = { ...buildRedisOptions(config), db: config.DATABASE, port: config.PORT };
  const writer = new Redis({ ...common, host: config.HOST });
  const reader = config.REPLICA_HOST === '' ? writer : new Redis({ ...common, host: config.REPLICA_HOST });
  return { writer, reader };
}

function createSentinel(config: RedisConfigSection): RedisClients {
  const tls = buildTlsOptions(config);
  const common: RedisOptions = {
    ...buildRedisOptions(config),
    db: config.DATABASE,
    sentinels: config.SENTINEL_NODES.map((node) => parseNode(node, 26379)),
    name: config.SENTINEL_SERVICE_NAME,
    sentinelUsername: optional(config.SENTINEL_USERNAME),
    sentinelPassword: optional(config.SENTINEL_PASSWORD),
    sentinelCommandTimeout: config.SENTINEL_SOCKET_TIMEOUT * SECONDS,
  };
  if (tls !== undefined) common.sentinelTLS = tls;
  const writer = new Redis({ ...common, role: 'master' });
  const reader = new Redis({ ...common, role: 'slave' });
  return { writer, reader };
}

function createCluster(config: RedisConfigSection): RedisClients {
  const { lazyConnect, enableOfflineQueue, enableAutoPipelining, retryStrategy, ...redisOptions } =
    buildRedisOptions(config);
  const options: ClusterOptions = {
    lazyConnect,
    enableOfflineQueue,
    enableAutoPipelining,
    scaleReads: config.CLUSTER_READ_FROM_REPLICAS ? 'all' : 'master',
    redisOptions,
  };
  if (retryStrategy !== undefined && retryStrategy !== null) {
    options.clusterRetryStrategy = retryStrategy;
  }
  const nodes: ClusterNode[] = config.CLUSTER_NODES.map((node) => parseNode(node, config.PORT));
  const cluster = new Cluster(nodes, options);
  return { writer: cluster, reader: cluster };
}

export function createRedisClients(config: RedisConfigSection): RedisClients {
  switch (config.MODE) {
    case RedisMode.Cluster:
      return createCluster(config);
    case RedisMode.Sentinel:
      return createSentinel(config);
    default:
      return createStandalone(config);
  }
}
