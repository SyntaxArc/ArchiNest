import { Logger } from '@nestjs/common';
import type { OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { Cluster } from 'ioredis';
import type { Redis } from 'ioredis';
import type { RedisConfigSection } from '../config/redis.section.js';
import { CacheError } from '../errors/cache.errors.js';
import { describeError, guarded, toCacheError } from '../errors/redis-error.mapper.js';
import { incrExArguments, parseIncrExResult, validateIncrEx } from '../internal/increx.js';
import { groupBySlot, keySlot } from '../internal/key-slot.js';
import { parseClusterNodes, parseClusterSlots, parseInfo, parseScored } from '../internal/replies.js';
import {
  DELETE_IF_EQUALS_SCRIPT,
  INCREX_SCRIPT,
  PEXPIRE_IF_EQUALS_SCRIPT,
} from '../internal/scripts.js';
import { RedisPort } from '../ports/redis.port.js';
import type {
  ClusterNodeInfo,
  ClusterSlotRange,
  IncrExOptions,
  IncrExResult,
  PubSubHandler,
  RedisHealthResult,
  RedisPipeline,
  RedisSubscription,
  RedisValue,
  ScanOptions,
  ScanPage,
  ScoredMember,
  SetOptions,
  TypeName,
  ZAddOptions,
  ZBound,
  ZCombineOptions,
  ZRangeOptions,
  ZRangeResult,
} from '../ports/redis.port.js';
import { IoredisPipeline } from './ioredis-pipeline.js';
import { createRedisClients } from './redis-client.factory.js';
import type { RedisClients } from './redis-client.factory.js';

interface ScriptedClient {
  archinestIncrex(key: string, ...args: string[]): Promise<unknown>;
  archinestDeleteIfEquals(key: string, value: string): Promise<number>;
  archinestPexpireIfEquals(key: string, value: string, milliseconds: string): Promise<number>;
}

function scriptsOf(client: Redis): ScriptedClient {
  return client as unknown as ScriptedClient;
}

function asArray<T>(value: T | T[]): T[] {
  return Array.isArray(value) ? value : [value];
}

function scanArguments(options: ScanOptions): string[] {
  const args: string[] = [];
  if (options.match !== undefined) args.push('MATCH', options.match);
  if (options.count !== undefined) args.push('COUNT', String(options.count));
  if (options.type !== undefined) args.push('TYPE', options.type);
  return args;
}

function stringify(mapping: Record<string, RedisValue>): Record<string, string> {
  return Object.fromEntries(Object.entries(mapping).map(([field, value]) => [field, String(value)]));
}

function setArguments(options: SetOptions): (string | number)[] {
  const args: (string | number)[] = [];
  if (options.ex !== undefined) args.push('EX', options.ex);
  if (options.px !== undefined) args.push('PX', options.px);
  if (options.exat !== undefined) args.push('EXAT', options.exat);
  if (options.pxat !== undefined) args.push('PXAT', options.pxat);
  if (options.nx === true) args.push('NX');
  if (options.xx === true) args.push('XX');
  if (options.keepTtl === true) args.push('KEEPTTL');
  return args;
}

function boundOf(value: ZBound): string {
  return String(value);
}

export class RedisAdapter extends RedisPort implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(RedisAdapter.name);
  private readonly subscribers = new Set<Redis | Cluster>();
  private readonly clients: RedisClients;
  private lastClientError: Error | undefined;

  constructor(
    readonly config: RedisConfigSection,
    clients: RedisClients = createRedisClients(config),
  ) {
    super();
    this.clients = clients;
    for (const client of this.uniqueClients()) {
      this.defineScripts(client);
      client.on('error', (error: Error) => {
        this.lastClientError = error;
        this.logger.warn(`Redis client error: ${describeError(error)}`);
      });
    }
  }

  get client(): Redis | Cluster {
    return this.clients.writer;
  }

  get readOnlyClient(): Redis | Cluster {
    return this.clients.reader;
  }

  private get w(): Redis {
    return this.clients.writer as Redis;
  }

  private get r(): Redis {
    return this.clients.reader as Redis;
  }

  private get isCluster(): boolean {
    return this.clients.writer instanceof Cluster;
  }

  private uniqueClients(): (Redis | Cluster)[] {
    return [...new Set([this.clients.writer, this.clients.reader])];
  }

  private defineScripts(client: Redis | Cluster): void {
    if (typeof client.defineCommand !== 'function') return;
    client.defineCommand('archinestIncrex', { numberOfKeys: 1, lua: INCREX_SCRIPT });
    client.defineCommand('archinestDeleteIfEquals', { numberOfKeys: 1, lua: DELETE_IF_EQUALS_SCRIPT });
    client.defineCommand('archinestPexpireIfEquals', { numberOfKeys: 1, lua: PEXPIRE_IF_EQUALS_SCRIPT });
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
        this.uniqueClients()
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
    const targets = [...this.uniqueClients(), ...this.subscribers];
    this.subscribers.clear();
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

  async ping(): Promise<boolean> {
    return guarded(async () => (await this.w.ping()) === 'PONG');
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
      const targets = this.isCluster ? (this.clients.writer as Cluster).nodes('master') : [this.w];
      const replies = await Promise.all(targets.map((node) => (asynchronous ? node.flushdb('ASYNC') : node.flushdb())));
      return replies.every((reply) => reply === 'OK');
    });
  }

  async configSet(name: string, value: string): Promise<boolean> {
    return guarded(async () => (await this.w.config('SET', name, value)) === 'OK');
  }

  async configGet(pattern = '*'): Promise<Record<string, string>> {
    return guarded(async () => {
      const reply = (await this.w.config('GET', pattern)) as unknown;
      if (!Array.isArray(reply)) return Object.fromEntries(Object.entries(reply as Record<string, string>));
      const result: Record<string, string> = {};
      for (let index = 0; index + 1 < reply.length; index += 2) {
        result[String(reply[index])] = String(reply[index + 1]);
      }
      return result;
    });
  }

  getPipeline(transaction = true): RedisPipeline {
    return new IoredisPipeline(transaction ? this.w.multi() : this.w.pipeline());
  }

  private async anyMaster<T>(work: (node: Redis) => Promise<T>): Promise<T | null> {
    if (!this.isCluster) return null;
    const [node] = (this.clients.writer as Cluster).nodes('master');
    if (node === undefined) throw new CacheError({ reason: 'cluster has no master node' });
    return work(node);
  }

  async clusterInfo(): Promise<Record<string, string> | null> {
    return guarded(async () => this.anyMaster(async (node) => parseInfo(String(await node.cluster('INFO')))));
  }

  async clusterNodes(): Promise<ClusterNodeInfo[] | null> {
    return guarded(async () => this.anyMaster(async (node) => parseClusterNodes(String(await node.cluster('NODES')))));
  }

  async clusterSlots(): Promise<ClusterSlotRange[] | null> {
    return guarded(async () => this.anyMaster(async (node) => parseClusterSlots(await node.cluster('SLOTS'))));
  }

  async clusterKeySlot(key: string): Promise<number | null> {
    return this.isCluster ? keySlot(key) : null;
  }

  async clusterCountKeysInSlot(slot: number): Promise<number | null> {
    if (!this.isCluster) return null;
    return guarded(async () => {
      const counts = await Promise.all(
        (this.clients.writer as Cluster).nodes('master').map(async (node) => Number(await node.cluster('COUNTKEYSINSLOT', slot))),
      );
      return counts.reduce((sum, count) => sum + count, 0);
    });
  }

  async clusterGetKeysInSlot(slot: number, count: number): Promise<string[] | null> {
    if (!this.isCluster) return null;
    return guarded(async () => {
      const found: string[] = [];
      for (const node of (this.clients.writer as Cluster).nodes('master')) {
        const keys = (await node.cluster('GETKEYSINSLOT', slot, count - found.length)) as string[];
        found.push(...keys);
        if (found.length >= count) break;
      }
      return found;
    });
  }

  private async perSlot<T>(
    keys: string[],
    run: (group: string[]) => Promise<T>,
  ): Promise<{ group: string[]; result: T }[]> {
    if (!this.isCluster || keys.length < 2) return [{ group: keys, result: await run(keys) }];
    const groups = [...groupBySlot(keys, (key) => key).values()];
    return Promise.all(groups.map(async (group) => ({ group, result: await run(group) })));
  }

  async get(key: string): Promise<string | null> {
    return guarded(() => this.r.get(key));
  }

  async set(key: string, value: RedisValue, options: SetOptions = {}): Promise<boolean> {
    return guarded(async () => (await this.w.call('SET', key, String(value), ...setArguments(options))) === 'OK');
  }

  async getSet(key: string, value: RedisValue): Promise<string | null> {
    return guarded(async () => (await this.w.call('SET', key, String(value), 'GET')) as string | null);
  }

  async getDel(key: string): Promise<string | null> {
    return guarded(() => this.w.getdel(key));
  }

  async mget(...keys: string[]): Promise<(string | null)[]> {
    if (keys.length === 0) return [];
    return guarded(async () => {
      const indexed = keys.map((key, index) => ({ key, index }));
      const values: (string | null)[] = new Array<string | null>(keys.length).fill(null);
      if (!this.isCluster) return this.r.mget(...keys);
      const groups = [...groupBySlot(indexed, (entry) => entry.key).values()];
      await Promise.all(
        groups.map(async (group) => {
          const found = await this.r.mget(...group.map((entry) => entry.key));
          group.forEach((entry, position) => {
            values[entry.index] = found[position] ?? null;
          });
        }),
      );
      return values;
    });
  }

  async mset(mapping: Record<string, RedisValue>): Promise<boolean> {
    const entries = Object.entries(stringify(mapping));
    if (entries.length === 0) return true;
    return guarded(async () => {
      const groups = this.isCluster ? [...groupBySlot(entries, ([key]) => key).values()] : [entries];
      const replies = await Promise.all(groups.map((group) => this.w.mset(Object.fromEntries(group))));
      return replies.every((reply) => reply === 'OK');
    });
  }

  async append(key: string, value: RedisValue): Promise<number> {
    return guarded(() => this.w.append(key, String(value)));
  }

  async exists(...keys: string[]): Promise<number> {
    if (keys.length === 0) return 0;
    return guarded(async () => {
      const parts = await this.perSlot(keys, (group) => this.r.exists(...group));
      return parts.reduce((sum, part) => sum + part.result, 0);
    });
  }

  async delete(...keys: string[]): Promise<number> {
    if (keys.length === 0) return 0;
    return guarded(async () => {
      const parts = await this.perSlot(keys, (group) => this.w.del(...group));
      return parts.reduce((sum, part) => sum + part.result, 0);
    });
  }

  async unlink(...keys: string[]): Promise<number> {
    if (keys.length === 0) return 0;
    return guarded(async () => {
      const parts = await this.perSlot(keys, (group) => this.w.unlink(...group));
      return parts.reduce((sum, part) => sum + part.result, 0);
    });
  }

  async keys(pattern = '*'): Promise<string[]> {
    return guarded(async () => {
      if (!this.isCluster) return this.r.keys(pattern);
      const lists = await Promise.all((this.clients.writer as Cluster).nodes('master').map((node) => node.keys(pattern)));
      return lists.flat();
    });
  }

  async type(key: string): Promise<TypeName> {
    return guarded(() => this.r.type(key));
  }

  async ttl(key: string): Promise<number> {
    return guarded(() => this.r.ttl(key));
  }

  async pttl(key: string): Promise<number> {
    return guarded(() => this.r.pttl(key));
  }

  async expire(key: string, seconds: number): Promise<boolean> {
    return guarded(async () => (await this.w.expire(key, seconds)) === 1);
  }

  async pexpire(key: string, milliseconds: number): Promise<boolean> {
    return guarded(async () => (await this.w.pexpire(key, milliseconds)) === 1);
  }

  async persist(key: string): Promise<boolean> {
    return guarded(async () => (await this.w.persist(key)) === 1);
  }

  async incrBy(key: string, amount = 1): Promise<number> {
    return guarded(() => this.w.incrby(key, amount));
  }

  async decrBy(key: string, amount = 1): Promise<number> {
    return guarded(() => this.w.decrby(key, amount));
  }

  async incrByFloat(key: string, amount: number): Promise<number> {
    return guarded(async () => Number(await this.w.incrbyfloat(key, amount)));
  }

  async increx(key: string, options: IncrExOptions = {}): Promise<IncrExResult> {
    validateIncrEx(options);
    return guarded(async () =>
      parseIncrExResult(await scriptsOf(this.w).archinestIncrex(key, ...incrExArguments(options))),
    );
  }

  async deleteIfEquals(key: string, value: string): Promise<boolean> {
    return guarded(async () => (await scriptsOf(this.w).archinestDeleteIfEquals(key, value)) === 1);
  }

  async pexpireIfEquals(key: string, value: string, milliseconds: number): Promise<boolean> {
    return guarded(
      async () => (await scriptsOf(this.w).archinestPexpireIfEquals(key, value, String(milliseconds))) === 1,
    );
  }

  async scan(cursor = '0', options: ScanOptions = {}): Promise<ScanPage> {
    if (this.isCluster) {
      throw new CacheError({ reason: 'scan() needs a single node; use scanIter() in cluster mode' });
    }
    return guarded(async () => {
      const [next, items] = (await this.r.call('SCAN', cursor, ...scanArguments(options))) as [string, string[]];
      return { cursor: String(next), items };
    });
  }

  async *scanIter(options: ScanOptions = {}): AsyncIterable<string> {
    const nodes = this.isCluster ? (this.clients.writer as Cluster).nodes('master') : [this.r];
    for (const node of nodes) {
      const stream = node.scanStream({ match: options.match, count: options.count, type: options.type });
      try {
        for await (const page of stream) yield* page as string[];
      } catch (error) {
        throw toCacheError(error);
      }
    }
  }

  async hset(name: string, field: string, value: RedisValue): Promise<number>;
  async hset(name: string, mapping: Record<string, RedisValue>): Promise<number>;
  async hset(name: string, fieldOrMapping: string | Record<string, RedisValue>, value?: RedisValue): Promise<number> {
    return guarded(() =>
      typeof fieldOrMapping === 'string'
        ? this.w.hset(name, fieldOrMapping, String(value))
        : this.w.hset(name, stringify(fieldOrMapping)),
    );
  }

  async hget(name: string, field: string): Promise<string | null> {
    return guarded(() => this.r.hget(name, field));
  }

  async hmget(name: string, ...fields: string[]): Promise<(string | null)[]> {
    if (fields.length === 0) return [];
    return guarded(() => this.r.hmget(name, ...fields));
  }

  async hgetall(name: string): Promise<Record<string, string>> {
    return guarded(() => this.r.hgetall(name));
  }

  async hdel(name: string, ...fields: string[]): Promise<number> {
    if (fields.length === 0) return 0;
    return guarded(() => this.w.hdel(name, ...fields));
  }

  async hexists(name: string, field: string): Promise<boolean> {
    return guarded(async () => (await this.r.hexists(name, field)) === 1);
  }

  async hkeys(name: string): Promise<string[]> {
    return guarded(() => this.r.hkeys(name));
  }

  async hvals(name: string): Promise<string[]> {
    return guarded(() => this.r.hvals(name));
  }

  async hlen(name: string): Promise<number> {
    return guarded(() => this.r.hlen(name));
  }

  async hincrBy(name: string, field: string, amount = 1): Promise<number> {
    return guarded(() => this.w.hincrby(name, field, amount));
  }

  async llen(name: string): Promise<number> {
    return guarded(() => this.r.llen(name));
  }

  async lpush(name: string, ...values: RedisValue[]): Promise<number> {
    return guarded(() => this.w.lpush(name, ...values.map(String)));
  }

  async rpush(name: string, ...values: RedisValue[]): Promise<number> {
    return guarded(() => this.w.rpush(name, ...values.map(String)));
  }

  async lpop(name: string): Promise<string | null>;
  async lpop(name: string, count: number): Promise<string[] | null>;
  async lpop(name: string, count?: number): Promise<string | string[] | null> {
    return guarded<string | string[] | null>(() => (count === undefined ? this.w.lpop(name) : this.w.lpop(name, count)));
  }

  async rpop(name: string): Promise<string | null>;
  async rpop(name: string, count: number): Promise<string[] | null>;
  async rpop(name: string, count?: number): Promise<string | string[] | null> {
    return guarded<string | string[] | null>(() => (count === undefined ? this.w.rpop(name) : this.w.rpop(name, count)));
  }

  async lrange(name: string, start: number, end: number): Promise<string[]> {
    return guarded(() => this.r.lrange(name, start, end));
  }

  async lrem(name: string, count: number, value: RedisValue): Promise<number> {
    return guarded(() => this.w.lrem(name, count, String(value)));
  }

  async lset(name: string, index: number, value: RedisValue): Promise<boolean> {
    return guarded(async () => (await this.w.lset(name, index, String(value))) === 'OK');
  }

  async sadd(name: string, ...values: RedisValue[]): Promise<number> {
    if (values.length === 0) return 0;
    return guarded(() => this.w.sadd(name, ...values.map(String)));
  }

  async srem(name: string, ...values: RedisValue[]): Promise<number> {
    if (values.length === 0) return 0;
    return guarded(() => this.w.srem(name, ...values.map(String)));
  }

  async scard(name: string): Promise<number> {
    return guarded(() => this.r.scard(name));
  }

  async sismember(name: string, value: RedisValue): Promise<boolean> {
    return guarded(async () => (await this.r.sismember(name, String(value))) === 1);
  }

  async smembers(name: string): Promise<Set<string>> {
    return guarded(async () => new Set(await this.r.smembers(name)));
  }

  async spop(name: string): Promise<string | null>;
  async spop(name: string, count: number): Promise<string[]>;
  async spop(name: string, count?: number): Promise<string | string[] | null> {
    return guarded(async () => {
      if (count === undefined) return this.w.spop(name);
      return (await this.w.spop(name, count)) ?? [];
    });
  }

  async sunion(...keys: string[]): Promise<Set<string>> {
    if (keys.length === 0) return new Set();
    return guarded(async () => new Set(await this.r.sunion(...keys)));
  }

  async sscan(name: string, cursor = '0', options: ScanOptions = {}): Promise<ScanPage> {
    return guarded(async () => {
      const [next, items] = (await this.r.call('SSCAN', name, cursor, ...scanArguments(options))) as [string, string[]];
      return { cursor: String(next), items };
    });
  }

  async *sscanIter(name: string, options: ScanOptions = {}): AsyncIterable<string> {
    const stream = this.r.sscanStream(name, { match: options.match, count: options.count });
    try {
      for await (const page of stream) yield* page as string[];
    } catch (error) {
      throw toCacheError(error);
    }
  }

  async zadd(name: string, members: Record<string, number>, options: ZAddOptions = {}): Promise<number> {
    const flags: string[] = [];
    if (options.nx === true) flags.push('NX');
    if (options.xx === true) flags.push('XX');
    if (options.gt === true) flags.push('GT');
    if (options.lt === true) flags.push('LT');
    if (options.ch === true) flags.push('CH');
    const pairs = Object.entries(members).flatMap(([member, score]) => [String(score), member]);
    if (pairs.length === 0) return 0;
    return guarded(async () => Number(await this.w.call('ZADD', name, ...flags, ...pairs)));
  }

  async zincrby(name: string, amount: number, member: string): Promise<number> {
    return guarded(async () => Number(await this.w.zincrby(name, amount, member)));
  }

  async zcard(name: string): Promise<number> {
    return guarded(() => this.r.zcard(name));
  }

  async zcount(name: string, min: ZBound, max: ZBound): Promise<number> {
    return guarded(() => this.r.zcount(name, boundOf(min), boundOf(max)));
  }

  async zscore(name: string, member: string): Promise<number | null> {
    return guarded(async () => {
      const score = await this.r.zscore(name, member);
      return score === null ? null : Number(score);
    });
  }

  async zrank(name: string, member: string): Promise<number | null> {
    return guarded(() => this.r.zrank(name, member));
  }

  async zrem(name: string, ...members: string[]): Promise<number> {
    if (members.length === 0) return 0;
    return guarded(() => this.w.zrem(name, ...members));
  }

  async zpopmax(name: string, count?: number): Promise<ScoredMember[]> {
    return guarded(async () => parseScored(await this.w.call('ZPOPMAX', name, ...(count === undefined ? [] : [String(count)]))));
  }

  async zpopmin(name: string, count?: number): Promise<ScoredMember[]> {
    return guarded(async () => parseScored(await this.w.call('ZPOPMIN', name, ...(count === undefined ? [] : [String(count)]))));
  }

  async zrange<O extends ZRangeOptions = object>(
    name: string,
    start: ZBound,
    end: ZBound,
    options?: O,
  ): Promise<ZRangeResult<O>> {
    const resolved: ZRangeOptions = options ?? {};
    const args: string[] = [name, boundOf(start), boundOf(end)];
    if (resolved.byScore === true) args.push('BYSCORE');
    if (resolved.byLex === true) args.push('BYLEX');
    if (resolved.desc === true) args.push('REV');
    if (resolved.offset !== undefined && resolved.count !== undefined) {
      args.push('LIMIT', String(resolved.offset), String(resolved.count));
    }
    return this.rangeCommand('ZRANGE', args, resolved.withScores === true);
  }

  async zrevrange<O extends { withScores?: boolean } = object>(
    name: string,
    start: number,
    end: number,
    options?: O,
  ): Promise<ZRangeResult<O>> {
    return this.rangeCommand('ZRANGE', [name, String(start), String(end), 'REV'], options?.withScores === true);
  }

  async zrangebyscore<O extends { offset?: number; count?: number; withScores?: boolean } = object>(
    name: string,
    min: ZBound,
    max: ZBound,
    options?: O,
  ): Promise<ZRangeResult<O>> {
    const args = [name, boundOf(min), boundOf(max), 'BYSCORE'];
    if (options?.offset !== undefined && options.count !== undefined) {
      args.push('LIMIT', String(options.offset), String(options.count));
    }
    return this.rangeCommand('ZRANGE', args, options?.withScores === true);
  }

  async zunion<O extends ZCombineOptions = object>(
    keys: string[] | Record<string, number>,
    options?: O,
  ): Promise<ZRangeResult<O>> {
    return this.combine('ZUNION', keys, options);
  }

  async zinter<O extends ZCombineOptions = object>(
    keys: string[] | Record<string, number>,
    options?: O,
  ): Promise<ZRangeResult<O>> {
    return this.combine('ZINTER', keys, options);
  }

  private combine<O extends ZCombineOptions>(
    command: 'ZUNION' | 'ZINTER',
    keys: string[] | Record<string, number>,
    options?: O,
  ): Promise<ZRangeResult<O>> {
    const names = Array.isArray(keys) ? keys : Object.keys(keys);
    const args: string[] = [String(names.length), ...names];
    if (!Array.isArray(keys)) args.push('WEIGHTS', ...Object.values(keys).map(String));
    if (options?.aggregate !== undefined) args.push('AGGREGATE', options.aggregate);
    return this.rangeCommand(command, args, options?.withScores === true);
  }

  private rangeCommand<O>(command: string, args: string[], withScores: boolean): Promise<ZRangeResult<O & { withScores?: boolean }>> {
    return guarded(async () => {
      const reply = await this.r.call(command, ...args, ...(withScores ? ['WITHSCORES'] : []));
      return (withScores ? parseScored(reply) : reply) as ZRangeResult<O & { withScores?: boolean }>;
    });
  }

  async publish(channel: string, message: string): Promise<number> {
    return guarded(() => this.w.publish(channel, message));
  }

  async pubsubChannels(pattern = '*'): Promise<string[]> {
    return guarded(async () => (await this.w.pubsub('CHANNELS', pattern)) as string[]);
  }

  async subscribe(channels: string | string[], handler: PubSubHandler): Promise<RedisSubscription> {
    const names = asArray(channels);
    return this.attach(
      (subscriber) => subscriber.on('message', (channel: string, message: string) => handler(message, channel)),
      (subscriber) => subscriber.subscribe(...names),
      (subscriber) => subscriber.unsubscribe(...names),
    );
  }

  async psubscribe(patterns: string | string[], handler: PubSubHandler): Promise<RedisSubscription> {
    const names = asArray(patterns);
    return this.attach(
      (subscriber) =>
        subscriber.on('pmessage', (pattern: string, channel: string, message: string) =>
          handler(message, channel, pattern),
        ),
      (subscriber) => subscriber.psubscribe(...names),
      (subscriber) => subscriber.punsubscribe(...names),
    );
  }

  private async attach(
    listen: (subscriber: Redis) => unknown,
    start: (subscriber: Redis) => Promise<unknown>,
    stop: (subscriber: Redis) => Promise<unknown>,
  ): Promise<RedisSubscription> {
    const subscriber = this.duplicateClient();
    this.subscribers.add(subscriber);
    subscriber.on('error', (error: Error) => this.logger.warn(`Redis subscriber error: ${describeError(error)}`));
    const typed = subscriber as Redis;
    listen(typed);
    try {
      await guarded(() => start(typed));
    } catch (error) {
      this.subscribers.delete(subscriber);
      subscriber.disconnect();
      throw error;
    }
    return {
      unsubscribe: async () => {
        if (!this.subscribers.delete(subscriber)) return;
        try {
          await stop(typed);
        } catch (error) {
          subscriber.disconnect();
          throw toCacheError(error);
        }
        subscriber.disconnect();
      },
    };
  }

  private duplicateClient(): Redis | Cluster {
    return this.isCluster
      ? (this.clients.writer as Cluster).duplicate([], { lazyConnect: false })
      : (this.clients.writer as Redis).duplicate({ lazyConnect: false });
  }
}

