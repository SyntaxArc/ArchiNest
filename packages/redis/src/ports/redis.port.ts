export type RedisValue = string | number;

export interface SetOptions {
  ex?: number;
  px?: number;
  exat?: number;
  pxat?: number;
  nx?: boolean;
  xx?: boolean;
  keepTtl?: boolean;
}

export interface IncrExOptions {
  byInt?: number;
  byFloat?: number;
  lBound?: number;
  uBound?: number;
  saturate?: boolean;
  ex?: number;
  px?: number;
  exat?: number;
  pxat?: number;
  persist?: boolean;
  enx?: boolean;
}

export type IncrExResult = [value: number, applied: number];

export interface ScanOptions {
  match?: string;
  count?: number;
  type?: string;
}

export interface ScanPage {
  cursor: string;
  items: string[];
}

export interface ScoredMember {
  member: string;
  score: number;
}

export interface ZAddOptions {
  nx?: boolean;
  xx?: boolean;
  gt?: boolean;
  lt?: boolean;
  ch?: boolean;
}

export type ZAggregate = 'SUM' | 'MIN' | 'MAX';

export interface ZRangeOptions {
  desc?: boolean;
  byScore?: boolean;
  byLex?: boolean;
  offset?: number;
  count?: number;
  withScores?: boolean;
}

export interface ZCombineOptions {
  aggregate?: ZAggregate;
  withScores?: boolean;
}

export type ZRangeResult<O extends { withScores?: boolean }> = O extends { withScores: true }
  ? ScoredMember[]
  : string[];

export type ZBound = number | string;

export type TypeName = 'string' | 'list' | 'set' | 'zset' | 'hash' | 'stream' | 'none' | (string & {});

export interface ClusterNodeInfo {
  id: string;
  address: string;
  flags: string[];
  master: string | null;
  linkState: string;
  slots: [start: number, end: number][];
}

export interface ClusterSlotRange {
  start: number;
  end: number;
  nodes: { host: string; port: number }[];
}

export type PubSubHandler = (message: string, channel: string, pattern?: string) => void;

export interface RedisSubscription {
  unsubscribe(): Promise<void>;
}

export type RedisHealthStatus = 'up' | 'down';

export interface RedisHealthDetail {
  status: RedisHealthStatus;
  mode?: string;
  latencyMs?: number;
  message?: string;
  code?: string;
}

export type RedisHealthResult = Record<string, RedisHealthDetail>;

export interface RedisPipeline {
  set(key: string, value: RedisValue, options?: SetOptions): this;
  get(key: string): this;
  delete(...keys: string[]): this;
  expire(key: string, seconds: number): this;
  pexpire(key: string, milliseconds: number): this;
  incrBy(key: string, amount?: number): this;
  hset(name: string, mapping: Record<string, RedisValue>): this;
  hget(name: string, field: string): this;
  hdel(name: string, ...fields: string[]): this;
  lpush(name: string, ...values: RedisValue[]): this;
  rpush(name: string, ...values: RedisValue[]): this;
  sadd(name: string, ...values: RedisValue[]): this;
  srem(name: string, ...values: RedisValue[]): this;
  zadd(name: string, members: Record<string, number>): this;
  zrem(name: string, ...members: string[]): this;
  publish(channel: string, message: string): this;
  exec(): Promise<unknown[]>;
}

export abstract class RedisPort {
  abstract close(): Promise<void>;
  abstract ping(): Promise<boolean>;
  abstract flushDb(asynchronous?: boolean): Promise<boolean>;
  abstract configSet(name: string, value: string): Promise<boolean>;
  abstract configGet(pattern?: string): Promise<Record<string, string>>;
  abstract getPipeline(transaction?: boolean): RedisPipeline;
  abstract check(key?: string): Promise<RedisHealthResult>;

  abstract clusterInfo(): Promise<Record<string, string> | null>;
  abstract clusterNodes(): Promise<ClusterNodeInfo[] | null>;
  abstract clusterSlots(): Promise<ClusterSlotRange[] | null>;
  abstract clusterKeySlot(key: string): Promise<number | null>;
  abstract clusterCountKeysInSlot(slot: number): Promise<number | null>;
  abstract clusterGetKeysInSlot(slot: number, count: number): Promise<string[] | null>;

  abstract get(key: string): Promise<string | null>;
  abstract set(key: string, value: RedisValue, options?: SetOptions): Promise<boolean>;
  abstract getSet(key: string, value: RedisValue): Promise<string | null>;
  abstract getDel(key: string): Promise<string | null>;
  abstract mget(...keys: string[]): Promise<(string | null)[]>;
  abstract mset(mapping: Record<string, RedisValue>): Promise<boolean>;
  abstract append(key: string, value: RedisValue): Promise<number>;
  abstract exists(...keys: string[]): Promise<number>;
  abstract delete(...keys: string[]): Promise<number>;
  abstract unlink(...keys: string[]): Promise<number>;
  abstract keys(pattern?: string): Promise<string[]>;
  abstract type(key: string): Promise<TypeName>;
  abstract ttl(key: string): Promise<number>;
  abstract pttl(key: string): Promise<number>;
  abstract expire(key: string, seconds: number): Promise<boolean>;
  abstract pexpire(key: string, milliseconds: number): Promise<boolean>;
  abstract persist(key: string): Promise<boolean>;
  abstract incrBy(key: string, amount?: number): Promise<number>;
  abstract decrBy(key: string, amount?: number): Promise<number>;
  abstract incrByFloat(key: string, amount: number): Promise<number>;
  abstract increx(key: string, options?: IncrExOptions): Promise<IncrExResult>;
  abstract deleteIfEquals(key: string, value: string): Promise<boolean>;
  abstract pexpireIfEquals(key: string, value: string, milliseconds: number): Promise<boolean>;
  abstract scan(cursor?: string, options?: ScanOptions): Promise<ScanPage>;
  abstract scanIter(options?: ScanOptions): AsyncIterable<string>;

  abstract hset(name: string, field: string, value: RedisValue): Promise<number>;
  abstract hset(name: string, mapping: Record<string, RedisValue>): Promise<number>;
  abstract hget(name: string, field: string): Promise<string | null>;
  abstract hmget(name: string, ...fields: string[]): Promise<(string | null)[]>;
  abstract hgetall(name: string): Promise<Record<string, string>>;
  abstract hdel(name: string, ...fields: string[]): Promise<number>;
  abstract hexists(name: string, field: string): Promise<boolean>;
  abstract hkeys(name: string): Promise<string[]>;
  abstract hvals(name: string): Promise<string[]>;
  abstract hlen(name: string): Promise<number>;
  abstract hincrBy(name: string, field: string, amount?: number): Promise<number>;

  abstract llen(name: string): Promise<number>;
  abstract lpush(name: string, ...values: RedisValue[]): Promise<number>;
  abstract rpush(name: string, ...values: RedisValue[]): Promise<number>;
  abstract lpop(name: string): Promise<string | null>;
  abstract lpop(name: string, count: number): Promise<string[] | null>;
  abstract rpop(name: string): Promise<string | null>;
  abstract rpop(name: string, count: number): Promise<string[] | null>;
  abstract lrange(name: string, start: number, end: number): Promise<string[]>;
  abstract lrem(name: string, count: number, value: RedisValue): Promise<number>;
  abstract lset(name: string, index: number, value: RedisValue): Promise<boolean>;

  abstract sadd(name: string, ...values: RedisValue[]): Promise<number>;
  abstract srem(name: string, ...values: RedisValue[]): Promise<number>;
  abstract scard(name: string): Promise<number>;
  abstract sismember(name: string, value: RedisValue): Promise<boolean>;
  abstract smembers(name: string): Promise<Set<string>>;
  abstract spop(name: string): Promise<string | null>;
  abstract spop(name: string, count: number): Promise<string[]>;
  abstract sunion(...keys: string[]): Promise<Set<string>>;
  abstract sscan(name: string, cursor?: string, options?: ScanOptions): Promise<ScanPage>;
  abstract sscanIter(name: string, options?: ScanOptions): AsyncIterable<string>;

  abstract zadd(name: string, members: Record<string, number>, options?: ZAddOptions): Promise<number>;
  abstract zincrby(name: string, amount: number, member: string): Promise<number>;
  abstract zcard(name: string): Promise<number>;
  abstract zcount(name: string, min: ZBound, max: ZBound): Promise<number>;
  abstract zscore(name: string, member: string): Promise<number | null>;
  abstract zrank(name: string, member: string): Promise<number | null>;
  abstract zrem(name: string, ...members: string[]): Promise<number>;
  abstract zpopmax(name: string, count?: number): Promise<ScoredMember[]>;
  abstract zpopmin(name: string, count?: number): Promise<ScoredMember[]>;
  abstract zrange<O extends ZRangeOptions = object>(
    name: string,
    start: ZBound,
    end: ZBound,
    options?: O,
  ): Promise<ZRangeResult<O>>;
  abstract zrevrange<O extends { withScores?: boolean } = object>(
    name: string,
    start: number,
    end: number,
    options?: O,
  ): Promise<ZRangeResult<O>>;
  abstract zrangebyscore<O extends { offset?: number; count?: number; withScores?: boolean } = object>(
    name: string,
    min: ZBound,
    max: ZBound,
    options?: O,
  ): Promise<ZRangeResult<O>>;
  abstract zunion<O extends ZCombineOptions = object>(
    keys: string[] | Record<string, number>,
    options?: O,
  ): Promise<ZRangeResult<O>>;
  abstract zinter<O extends ZCombineOptions = object>(
    keys: string[] | Record<string, number>,
    options?: O,
  ): Promise<ZRangeResult<O>>;

  abstract publish(channel: string, message: string): Promise<number>;
  abstract pubsubChannels(pattern?: string): Promise<string[]>;
  abstract subscribe(channels: string | string[], handler: PubSubHandler): Promise<RedisSubscription>;
  abstract psubscribe(patterns: string | string[], handler: PubSubHandler): Promise<RedisSubscription>;
}
