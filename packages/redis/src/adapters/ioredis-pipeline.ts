import type { ChainableCommander } from 'ioredis';
import { setArguments } from '../internal/arguments.js';
import { toCacheError } from '../internal/error-mapping.js';
import type { RedisPipeline, RedisValue } from '../ports/redis.types.js';
import type { SetOptions } from '../resources/strings/strings.types.js';

type Mapper = (value: unknown) => unknown;

const identity: Mapper = (value) => value;
const toBoolean: Mapper = (value) => value === 'OK' || value === 1;

export class IoredisPipeline implements RedisPipeline {
  private readonly mappers: Mapper[] = [];

  constructor(private readonly commander: ChainableCommander) {}

  private queue(mapper: Mapper): this {
    this.mappers.push(mapper);
    return this;
  }

  set(key: string, value: RedisValue, options: SetOptions = {}): this {
    this.commander.call('SET', key, String(value), ...setArguments(options));
    return this.queue(toBoolean);
  }

  get(key: string): this {
    this.commander.get(key);
    return this.queue(identity);
  }

  delete(...keys: string[]): this {
    this.commander.del(...keys);
    return this.queue(identity);
  }

  expire(key: string, seconds: number): this {
    this.commander.expire(key, seconds);
    return this.queue(toBoolean);
  }

  pexpire(key: string, milliseconds: number): this {
    this.commander.pexpire(key, milliseconds);
    return this.queue(toBoolean);
  }

  incrBy(key: string, amount = 1): this {
    this.commander.incrby(key, amount);
    return this.queue(identity);
  }

  hset(name: string, mapping: Record<string, RedisValue>): this {
    this.commander.hset(name, Object.fromEntries(Object.entries(mapping).map(([field, value]) => [field, String(value)])));
    return this.queue(identity);
  }

  hget(name: string, field: string): this {
    this.commander.hget(name, field);
    return this.queue(identity);
  }

  hdel(name: string, ...fields: string[]): this {
    this.commander.hdel(name, ...fields);
    return this.queue(identity);
  }

  lpush(name: string, ...values: RedisValue[]): this {
    this.commander.lpush(name, ...values.map(String));
    return this.queue(identity);
  }

  rpush(name: string, ...values: RedisValue[]): this {
    this.commander.rpush(name, ...values.map(String));
    return this.queue(identity);
  }

  sadd(name: string, ...values: RedisValue[]): this {
    this.commander.sadd(name, ...values.map(String));
    return this.queue(identity);
  }

  srem(name: string, ...values: RedisValue[]): this {
    this.commander.srem(name, ...values.map(String));
    return this.queue(identity);
  }

  zadd(name: string, members: Record<string, number>): this {
    this.commander.call('ZADD', name, ...Object.entries(members).flatMap(([member, score]) => [String(score), member]));
    return this.queue(Number);
  }

  zrem(name: string, ...members: string[]): this {
    this.commander.zrem(name, ...members);
    return this.queue(identity);
  }

  publish(channel: string, message: string): this {
    this.commander.publish(channel, message);
    return this.queue(identity);
  }

  async exec(): Promise<unknown[]> {
    let replies: [Error | null, unknown][] | null;
    try {
      replies = await this.commander.exec();
    } catch (error) {
      throw toCacheError(error);
    }
    if (replies === null) return [];
    const failed = replies.find(([error]) => error !== null);
    if (failed !== undefined) throw toCacheError(failed[0]);
    return replies.map(([, value], index) => (this.mappers[index] ?? identity)(value));
  }
}
