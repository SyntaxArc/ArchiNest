import { Logger } from '@nestjs/common';
import type { OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { Cluster } from 'ioredis';
import type { Redis } from 'ioredis';
import { BaseConfig, ConfigurationError, RedisMode } from '@archinest/core';
import type { RedisConfigSection } from '@archinest/core';
import { applyCommandRouting } from '../internal/command-routing.js';
import type { RedisCommandRouting } from '../internal/command-routing.js';
import { PinnedConnection, RedisConnection, createRedisClients } from '../internal/connection.js';
import { asArray } from '../internal/arguments.js';
import type { RedisClients } from '../internal/connection.js';
import { describeError, guarded, toCacheError } from '../internal/error-mapping.js';
import {
  failFastOnMissingSocket,
  insecureSettings,
  retryTimedOutCommands,
  startHealthChecks,
} from '../internal/resilience.js';
import { defineScripts } from '../internal/scripts.js';
import { RedisPort } from '../ports/redis.port.js';
import type { ClientListOptions, RedisHealthResult, SketchOptions } from '../ports/redis.types.js';
import type { RedisPipeline, RedisWatchScope } from '../ports/pipeline.types.js';
import { ArraysAdapter } from '../resources/arrays/arrays.adapter.js';
import { backupCommand, backupStatusReply } from '../resources/backup/backup.js';
import { parseClientList } from '../internal/replies.js';
import { ClusterAdapter } from '../resources/cluster/cluster.adapter.js';
import { HashesAdapter } from '../resources/hashes/hashes.adapter.js';
import { KeysAdapter } from '../resources/keys/keys.adapter.js';
import { ListsAdapter } from '../resources/lists/lists.adapter.js';
import { PubsubAdapter } from '../resources/pubsub/pubsub.adapter.js';
import { ClientSideCache } from '../client-cache/client-cache.js';
import { cacheCluster } from '../client-cache/cluster-client-cache.js';
import type { ClientCacheHandle } from '../client-cache/cluster-client-cache.js';
import type { RedisClientCacheOptions } from '../client-cache/client-cache.js';
import { RedisSearchHandle, listSearchIndexes } from '../resources/search/search.adapter.js';
import type { RedisSearchHandlePort } from '../resources/search/search.port.js';
import { SetsAdapter } from '../resources/sets/sets.adapter.js';
import { SortedSetsAdapter } from '../resources/sorted-sets/sorted-sets.adapter.js';
import { StreamsAdapter } from '../resources/streams/streams.adapter.js';
import { StringsAdapter } from '../resources/strings/strings.adapter.js';
import { recordedPipeline } from '../pipeline/ioredis-transport.js';
import { commandResources } from '../pipeline/command-resources.js';

export interface RedisAdapterOptions {
  clientCache?: RedisClientCacheOptions;
  commandRouting?: RedisCommandRouting;
}

export class RedisAdapter extends RedisPort implements OnModuleInit, OnApplicationShutdown {
  readonly keys: KeysAdapter;
  readonly strings: StringsAdapter;
  readonly hashes: HashesAdapter;
  readonly lists: ListsAdapter;
  readonly sets: SetsAdapter;
  readonly sortedSets: SortedSetsAdapter;
  readonly streams: StreamsAdapter;
  readonly pubsub: PubsubAdapter;
  readonly cluster: ClusterAdapter;
  readonly arrays: ArraysAdapter;
  private readonly logger = new Logger(RedisAdapter.name);
  private readonly connection: RedisConnection;
  private lastClientError: Error | undefined;
  private caches: ClientCacheHandle[] = [];
  private readonly stopHealthChecks: () => void;

  constructor(
    readonly config: RedisConfigSection = BaseConfig.globalConfig().REDIS,
    clients: RedisClients = createRedisClients(config),
    options: RedisAdapterOptions = {},
  ) {
    super();
    this.connection = new RedisConnection(clients);
    for (const client of this.connection.uniqueClients()) {
      defineScripts(client);
      this.harden(client);
      client.on('error', (error: Error) => {
        this.lastClientError = error;
        this.logger.warn(`Redis client error: ${describeError(error)}`);
      });
    }
    if (options.commandRouting !== undefined) this.routeCommands(options.commandRouting);
    this.stopHealthChecks = startHealthChecks(this.connection.uniqueClients(), config.HEALTH_CHECK_INTERVAL);
    for (const warning of insecureSettings(config)) this.logger.warn(warning);
    if (options.clientCache !== undefined) this.caches = this.enableClientCache(options.clientCache);
    this.keys = new KeysAdapter(this.connection);
    this.strings = new StringsAdapter(this.connection);
    this.hashes = new HashesAdapter(this.connection);
    this.lists = new ListsAdapter(this.connection);
    this.sets = new SetsAdapter(this.connection);
    this.sortedSets = new SortedSetsAdapter(this.connection);
    this.streams = new StreamsAdapter(this.connection);
    this.pubsub = new PubsubAdapter(this.connection, this.logger);
    this.cluster = new ClusterAdapter(this.connection);
    this.arrays = new ArraysAdapter(this.connection);
  }

  private harden(client: Redis | Cluster): void {
    if (this.config.RETRY.ON_TIMEOUT) retryTimedOutCommands(client, this.config);
    if (this.config.RETRY.FAIL_FAST_MISSING_SOCKET) failFastOnMissingSocket(client as Redis, this.config.UNIX_SOCKET_PATH);
  }

  private routeCommands(routing: RedisCommandRouting): void {
    if (this.config.MODE !== RedisMode.Cluster) {
      throw new ConfigurationError({ reason: 'command routing needs cluster mode' });
    }
    applyCommandRouting(this.client as Cluster, routing);
  }

  private enableClientCache(options: RedisClientCacheOptions): ClientCacheHandle[] {
    if (this.config.MODE === RedisMode.Sentinel) {
      throw new ConfigurationError({ reason: 'client side caching is not supported in sentinel mode' });
    }
    if (this.config.PROTOCOL !== 3) {
      throw new ConfigurationError({ reason: 'client side caching requires REDIS__PROTOCOL 3' });
    }
    const report = (error: unknown): void => this.logger.warn(`Redis client cache: ${describeError(error)}`);
    if (this.config.MODE === RedisMode.Cluster) return [cacheCluster(this.client as Cluster, options, report)];
    return this.connection.uniqueClients().map((client) => new ClientSideCache(client as Redis, options, report));
  }

  get client(): Redis | Cluster {
    return this.connection.clients.writer;
  }

  get readOnlyClient(): Redis | Cluster {
    return this.connection.clients.reader;
  }

  async onModuleInit(): Promise<void> {
    if (!this.config.LAZY_CONNECT) await this.connect();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.close();
  }

  async connect(): Promise<void> {
    this.lastClientError = undefined;
    try {
      await Promise.all(
        this.connection
          .uniqueClients()
          .filter((client) => client.status === 'wait')
          .map((client) => client.connect()),
      );
    } catch (error) {
      throw toCacheError(this.moreSpecific(error));
    }
  }

  private moreSpecific(error: unknown): unknown {
    const generic = error instanceof Error && /connection is closed/i.test(error.message);
    return generic && this.lastClientError !== undefined ? this.lastClientError : error;
  }

  async close(): Promise<void> {
    this.stopHealthChecks();
    for (const cache of this.caches) cache.close();
    const targets = [...this.connection.uniqueClients(), ...this.connection.subscribers];
    this.connection.subscribers.clear();
    this.connection.forgetBlocking();
    await Promise.allSettled(
      targets.map(async (client) => {
        if (client.status === 'end') return;
        try {
          await client.quit();
        } catch {
          client.disconnect();
        }
      }),
    );
  }

  async backupStart(): Promise<string> {
    return String(await backupCommand(this.connection, 'START'));
  }

  async backupStatus(): Promise<Record<string, unknown>> {
    return backupStatusReply(await backupCommand(this.connection, 'STATUS'));
  }

  async backupList(): Promise<string[]> {
    return ((await backupCommand(this.connection, 'LIST')) as unknown[]).map(String);
  }

  async backupSeal(): Promise<string> {
    return String(await backupCommand(this.connection, 'SEAL'));
  }

  async backupAbort(): Promise<string> {
    return String(await backupCommand(this.connection, 'ABORT'));
  }

  async backupCleanup(): Promise<string> {
    return String(await backupCommand(this.connection, 'CLEANUP'));
  }

  async ping(): Promise<boolean> {
    return guarded(async () => (await this.connection.writer.ping()) === 'PONG');
  }

  async check(key = 'redis'): Promise<RedisHealthResult> {
    const started = performance.now();
    try {
      await this.ping();
      return {
        [key]: { status: 'up', mode: this.config.MODE, latencyMs: Math.round(performance.now() - started) },
      };
    } catch (error) {
      const mapped = toCacheError(error);
      return { [key]: { status: 'down', mode: this.config.MODE, message: mapped.message, code: mapped.code } };
    }
  }

  async flushDb(asynchronous = false): Promise<boolean> {
    return guarded(async () => {
      const targets = this.connection.isCluster ? this.connection.masters() : [this.connection.writer];
      const replies = await Promise.all(targets.map((node) => (asynchronous ? node.flushdb('ASYNC') : node.flushdb())));
      return replies.every((reply) => reply === 'OK');
    });
  }

  async configSet(name: string, value: string): Promise<boolean> {
    return guarded(async () => (await this.connection.writer.config('SET', name, value)) === 'OK');
  }

  async configGet(pattern = '*'): Promise<Record<string, string>> {
    return guarded(async () => {
      const reply = (await this.connection.writer.config('GET', pattern)) as unknown;
      if (!Array.isArray(reply)) return Object.fromEntries(Object.entries(reply as Record<string, string>));
      const result: Record<string, string> = {};
      for (let index = 0; index + 1 < reply.length; index += 2) {
        result[String(reply[index])] = String(reply[index + 1]);
      }
      return result;
    });
  }

  async clientList(options: ClientListOptions = {}): Promise<Record<string, string>[]> {
    const args: string[] = ['LIST'];
    if (options.type !== undefined) args.push('TYPE', options.type);
    if (options.ids !== undefined) args.push('ID', ...options.ids.map(String));
    return guarded(async () => parseClientList(String(await this.connection.writer.call('CLIENT', ...args))));
  }

  async cmsInitByDim(key: string, width: number, depth: number, options: SketchOptions = {}): Promise<boolean> {
    return this.initSketch('CMS.INITBYDIM', [key, String(width), String(depth)], options);
  }

  async cmsInitByProb(key: string, error: number, probability: number, options: SketchOptions = {}): Promise<boolean> {
    return this.initSketch('CMS.INITBYPROB', [key, String(error), String(probability)], options);
  }

  private async initSketch(command: string, args: string[], options: SketchOptions): Promise<boolean> {
    const cell = options.cellSize === undefined ? [] : ['CELL_SIZE', String(options.cellSize)];
    return guarded(async () => (await this.connection.writer.call(command, ...args, ...cell)) === 'OK');
  }

  searchIndex(name: string): RedisSearchHandlePort {
    return new RedisSearchHandle(this.connection, name);
  }

  listSearchIndexes(): Promise<string[]> {
    return listSearchIndexes(this.connection);
  }

  getPipeline(transaction = true): RedisPipeline {
    const { writer } = this.connection;
    return recordedPipeline(() => (transaction ? writer.multi() : writer.pipeline()), this.logger);
  }

  watch<T>(keys: string | string[], work: (watched: RedisWatchScope) => Promise<T>): Promise<T> {
    return this.connection.watching(asArray(keys), (client) =>
      work({
        ...commandResources(new PinnedConnection(client), this.logger),
        multi: () => recordedPipeline(() => client.multi(), this.logger),
      }),
    );
  }
}
