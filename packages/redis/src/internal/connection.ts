import { readFileSync } from 'node:fs';
import type { ConnectionOptions } from 'node:tls';
import { Cluster, Redis } from 'ioredis';
import type { ClusterNode, ClusterOptions, RedisOptions } from 'ioredis';
import { CacheError, RedisMode } from '@archinest/core';
import type { RedisConfigSection } from '@archinest/core';
import { groupBySlot, keySlot } from '../resources/cluster/key-slot.js';
import { guarded } from './error-mapping.js';
import { defineScripts } from './scripts.js';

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

export function buildTlsOptions(config: RedisConfigSection): ConnectionOptions | undefined {
  if (!config.TLS.IS_ENABLED) return undefined;
  const tls: ConnectionOptions = { rejectUnauthorized: true };
  if (config.TLS.CA_CERTS !== '') tls.ca = readFileSync(config.TLS.CA_CERTS);
  if (config.TLS.CERTFILE !== '' && config.TLS.KEYFILE !== '') {
    tls.cert = readFileSync(config.TLS.CERTFILE);
    tls.key = readFileSync(config.TLS.KEYFILE);
  }
  if (!config.TLS.CHECK_HOSTNAME) tls.checkServerIdentity = () => undefined;
  return tls;
}

export function buildRetryStrategy(config: RedisConfigSection): RedisOptions['retryStrategy'] {
  const base = config.RETRY.BACKOFF_BASE * SECONDS;
  const cap = config.RETRY.BACKOFF_CAP * SECONDS;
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
  if (config.RETRY.ATTEMPTS !== undefined) {
    options.maxRetriesPerRequest = config.RETRY.ATTEMPTS;
    options.retryStrategy = buildRetryStrategy(config);
  }
  if (config.SOCKET_KEEPALIVE === false) Object.assign(options, { keepAlive: null });
  return options;
}

function createStandalone(config: RedisConfigSection): RedisClients {
  if (config.UNIX_SOCKET_PATH !== '') {
    const client = new Redis({ ...buildRedisOptions(config), db: config.DATABASE, path: config.UNIX_SOCKET_PATH });
    return { writer: client, reader: client };
  }
  const common = { ...buildRedisOptions(config), db: config.DATABASE, port: config.PORT };
  const writer = new Redis({ ...common, host: config.MASTER_HOST });
  const reader = config.SLAVE_HOST === '' ? writer : new Redis({ ...common, host: config.SLAVE_HOST });
  return { writer, reader };
}

function createSentinel(config: RedisConfigSection): RedisClients {
  const tls = buildTlsOptions(config);
  const common: RedisOptions = {
    ...buildRedisOptions(config),
    db: config.DATABASE,
    sentinels: config.SENTINEL.NODES.map((node) => parseNode(node, 26379)),
    name: config.SENTINEL.SERVICE_NAME,
    sentinelUsername: optional(config.SENTINEL.USERNAME),
    sentinelPassword: optional(config.SENTINEL.PASSWORD),
    sentinelCommandTimeout: config.SENTINEL.SOCKET_TIMEOUT * SECONDS,
  };
  if (tls !== undefined) common.sentinelTLS = tls;
  const writer = new Redis({ ...common, role: 'master' });
  const reader = new Redis({ ...common, role: 'slave' });
  return { writer, reader };
}

export function paceTopologyRefresh(cluster: Cluster, minimumMs: number, now: () => number = () => performance.now()): void {
  if (minimumMs <= 0) return;
  const refresh = cluster.refreshSlotsCache.bind(cluster);
  let last = Number.NEGATIVE_INFINITY;
  cluster.refreshSlotsCache = (callback) => {
    if (cluster.status === 'ready' && now() - last < minimumMs) {
      callback?.();
      return;
    }
    last = now();
    refresh(callback);
  };
}

function createCluster(config: RedisConfigSection): RedisClients {
  const { lazyConnect, enableOfflineQueue, enableAutoPipelining, retryStrategy, ...redisOptions } =
    buildRedisOptions(config);
  const options: ClusterOptions = {
    lazyConnect,
    enableOfflineQueue,
    enableAutoPipelining,
    scaleReads: config.CLUSTER.READ_FROM_REPLICAS ? 'all' : 'master',
    redisOptions,
  };
  if (retryStrategy !== undefined && retryStrategy !== null) {
    options.clusterRetryStrategy = retryStrategy;
  }
  const nodes: ClusterNode[] = config.CLUSTER.NODES.map((node) => parseNode(node, config.PORT));
  const cluster = new Cluster(nodes, options);
  paceTopologyRefresh(cluster, (config.CLUSTER.TOPOLOGY_REFRESH_MIN_INTERVAL ?? 0) * SECONDS);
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

export class RedisConnection {
  readonly subscribers = new Set<Redis | Cluster>();
  private readonly idleBlocking: Redis[] = [];
  private readonly idleWatchers = new Map<Redis, Redis[]>();

  constructor(readonly clients: RedisClients) {}

  get writer(): Redis {
    return this.clients.writer as Redis;
  }

  get reader(): Redis {
    return this.clients.reader as Redis;
  }

  get isCluster(): boolean {
    return this.clients.writer instanceof Cluster;
  }

  uniqueClients(): (Redis | Cluster)[] {
    return [...new Set([this.clients.writer, this.clients.reader])];
  }

  masters(): Redis[] {
    return (this.clients.writer as Cluster).nodes('master');
  }

  async anyMaster<T>(work: (node: Redis) => Promise<T>): Promise<T | null> {
    if (!this.isCluster) return null;
    const [node] = this.masters();
    if (node === undefined) throw new CacheError({ reason: 'cluster has no master node' });
    return work(node);
  }

  async shardOwner(key: string): Promise<Redis | undefined> {
    if (!this.isCluster) return undefined;
    const cluster = this.clients.writer as Cluster;
    if (cluster.status !== 'ready') await cluster.ping();
    const [address] = cluster.slots[keySlot(key)] ?? [];
    const owner = this.masters().find((node) => `${node.options.host}:${node.options.port}` === address);
    if (owner === undefined) throw new CacheError({ reason: 'no cluster node serves the slot' });
    return owner;
  }

  async perSlot<T>(keys: string[], run: (group: string[]) => Promise<T>): Promise<{ group: string[]; result: T }[]> {
    if (!this.isCluster || keys.length < 2) return [{ group: keys, result: await run(keys) }];
    const groups = [...groupBySlot(keys, (key) => key).values()];
    return Promise.all(groups.map(async (group) => ({ group, result: await run(group) })));
  }

  async blocking<T>(work: (client: Redis) => Promise<T>): Promise<T> {
    const client = this.idleBlocking.pop() ?? this.blockingClient();
    try {
      const result = await work(client);
      this.idleBlocking.push(client);
      return result;
    } catch (error) {
      this.subscribers.delete(client);
      client.disconnect();
      throw error;
    }
  }

  async watching<T>(keys: string[], work: (client: Redis) => Promise<T>): Promise<T> {
    const source = await guarded(() => this.nodeFor(keys));
    const client = await guarded(() => this.watcherOf(source));
    try {
      await guarded(() => client.watch(...keys));
      return await work(client);
    } finally {
      await this.releaseWatcher(source, client);
    }
  }

  forgetBlocking(): void {
    this.idleBlocking.length = 0;
    this.idleWatchers.clear();
  }

  private async nodeFor(keys: string[]): Promise<Redis> {
    const [first] = keys;
    if (first === undefined) throw new CacheError({ reason: 'watch() needs at least one key' });
    if (!this.isCluster) return this.writer;
    if (new Set(keys.map(keySlot)).size > 1) {
      throw new CacheError({ reason: 'watched keys must share one cluster slot' });
    }
    return (await this.shardOwner(first)) as Redis;
  }

  private async watcherOf(source: Redis): Promise<Redis> {
    const idle = this.idleWatchers.get(source)?.pop();
    if (idle?.status === 'ready') return idle;
    const client = source.duplicate({ lazyConnect: true, retryStrategy: () => null });
    client.on('error', () => undefined);
    defineScripts(client);
    this.subscribers.add(client);
    await client.connect();
    return client;
  }

  private async releaseWatcher(source: Redis, client: Redis): Promise<void> {
    try {
      await client.unwatch();
      this.idleWatchers.set(source, [...(this.idleWatchers.get(source) ?? []), client]);
    } catch {
      this.subscribers.delete(client);
      client.disconnect();
    }
  }

  private blockingClient(): Redis {
    const client = this.isCluster
      ? (this.clients.writer as Cluster).duplicate([], {
          lazyConnect: false,
          redisOptions: { ...(this.clients.writer as Cluster).options.redisOptions, commandTimeout: undefined },
        })
      : (this.clients.writer as Redis).duplicate({ lazyConnect: false, commandTimeout: undefined });
    client.on('error', () => undefined);
    this.subscribers.add(client);
    return client as Redis;
  }

  duplicate(): Redis | Cluster {
    return this.isCluster
      ? (this.clients.writer as Cluster).duplicate([], { lazyConnect: false })
      : (this.clients.writer as Redis).duplicate({ lazyConnect: false });
  }
}

export class PinnedConnection extends RedisConnection {
  constructor(client: Redis) {
    super({ writer: client, reader: client });
  }

  override blocking<T>(work: (client: Redis) => Promise<T>): Promise<T> {
    return work(this.writer);
  }
}
