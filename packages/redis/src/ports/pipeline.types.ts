import type { ArraysPort } from '../resources/arrays/arrays.port.js';
import type { HashesPort } from '../resources/hashes/hashes.port.js';
import type { KeysPort } from '../resources/keys/keys.port.js';
import type { ListsPort } from '../resources/lists/lists.port.js';
import type { PubsubPort } from '../resources/pubsub/pubsub.port.js';
import type { SetsPort } from '../resources/sets/sets.port.js';
import type { SortedSetsPort } from '../resources/sorted-sets/sorted-sets.port.js';
import type { StreamsPort } from '../resources/streams/streams.port.js';
import type { StringsPort } from '../resources/strings/strings.port.js';
import type { SetOptions } from '../resources/strings/strings.types.js';
import type { RedisValue } from './redis.types.js';

type Commands<T> = {
  readonly [K in keyof T as T[K] extends (...args: never[]) => Promise<unknown> ? K : never]: T[K];
};

export interface RedisCommandResources {
  readonly keys: Commands<KeysPort>;
  readonly strings: Commands<StringsPort>;
  readonly hashes: Commands<HashesPort>;
  readonly lists: Commands<ListsPort>;
  readonly sets: Commands<SetsPort>;
  readonly sortedSets: Commands<SortedSetsPort>;
  readonly streams: Commands<StreamsPort>;
  readonly arrays: Commands<ArraysPort>;
  readonly pubsub: Pick<PubsubPort, 'publish' | 'spublish' | 'pubsubChannels'>;
}

export interface RedisWatchScope extends RedisCommandResources {
  multi(): RedisPipeline;
}

export interface RedisPipeline extends RedisCommandResources {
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
  call(command: string, ...args: RedisValue[]): this;
  exec(): Promise<unknown[]>;
}
