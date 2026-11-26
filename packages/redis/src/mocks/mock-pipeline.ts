import { toCacheError } from '../internal/error-mapping.js';
import type { RedisPort } from '../ports/redis.port.js';
import type { RedisPipeline, RedisValue } from '../ports/redis.types.js';
import type { SetOptions } from '../resources/strings/strings.types.js';

export class MockPipeline implements RedisPipeline {
  private readonly operations: (() => Promise<unknown>)[] = [];

  constructor(private readonly target: RedisPort) {}

  private queue(operation: () => Promise<unknown>): this {
    this.operations.push(operation);
    return this;
  }

  set(key: string, value: RedisValue, options?: SetOptions): this {
    return this.queue(() => this.target.strings.set(key, value, options));
  }

  get(key: string): this {
    return this.queue(() => this.target.strings.get(key));
  }

  delete(...keys: string[]): this {
    return this.queue(() => this.target.keys.delete(...keys));
  }

  expire(key: string, seconds: number): this {
    return this.queue(() => this.target.keys.expire(key, seconds));
  }

  pexpire(key: string, milliseconds: number): this {
    return this.queue(() => this.target.keys.pexpire(key, milliseconds));
  }

  incrBy(key: string, amount?: number): this {
    return this.queue(() => this.target.strings.incrBy(key, amount));
  }

  hset(name: string, mapping: Record<string, RedisValue>): this {
    return this.queue(() => this.target.hashes.hset(name, mapping));
  }

  hget(name: string, field: string): this {
    return this.queue(() => this.target.hashes.hget(name, field));
  }

  hdel(name: string, ...fields: string[]): this {
    return this.queue(() => this.target.hashes.hdel(name, ...fields));
  }

  lpush(name: string, ...values: RedisValue[]): this {
    return this.queue(() => this.target.lists.lpush(name, ...values));
  }

  rpush(name: string, ...values: RedisValue[]): this {
    return this.queue(() => this.target.lists.rpush(name, ...values));
  }

  sadd(name: string, ...values: RedisValue[]): this {
    return this.queue(() => this.target.sets.sadd(name, ...values));
  }

  srem(name: string, ...values: RedisValue[]): this {
    return this.queue(() => this.target.sets.srem(name, ...values));
  }

  zadd(name: string, members: Record<string, number>): this {
    return this.queue(() => this.target.sortedSets.zadd(name, members));
  }

  zrem(name: string, ...members: string[]): this {
    return this.queue(() => this.target.sortedSets.zrem(name, ...members));
  }

  publish(channel: string, message: string): this {
    return this.queue(() => this.target.pubsub.publish(channel, message));
  }

  async exec(): Promise<unknown[]> {
    const results: unknown[] = [];
    let failure: unknown;
    for (const operation of this.operations.splice(0)) {
      try {
        results.push(await operation());
      } catch (error) {
        failure ??= error;
        results.push(undefined);
      }
    }
    if (failure !== undefined) throw toCacheError(failure);
    return results;
  }
}
