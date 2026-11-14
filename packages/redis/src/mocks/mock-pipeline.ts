import { toCacheError } from '../errors/redis-error.mapper.js';
import type { RedisPipeline, RedisPort, RedisValue, SetOptions } from '../ports/redis.port.js';

export class MockPipeline implements RedisPipeline {
  private readonly operations: (() => Promise<unknown>)[] = [];

  constructor(private readonly target: RedisPort) {}

  private queue(operation: () => Promise<unknown>): this {
    this.operations.push(operation);
    return this;
  }

  set(key: string, value: RedisValue, options?: SetOptions): this {
    return this.queue(() => this.target.set(key, value, options));
  }

  get(key: string): this {
    return this.queue(() => this.target.get(key));
  }

  delete(...keys: string[]): this {
    return this.queue(() => this.target.delete(...keys));
  }

  expire(key: string, seconds: number): this {
    return this.queue(() => this.target.expire(key, seconds));
  }

  pexpire(key: string, milliseconds: number): this {
    return this.queue(() => this.target.pexpire(key, milliseconds));
  }

  incrBy(key: string, amount?: number): this {
    return this.queue(() => this.target.incrBy(key, amount));
  }

  hset(name: string, mapping: Record<string, RedisValue>): this {
    return this.queue(() => this.target.hset(name, mapping));
  }

  hget(name: string, field: string): this {
    return this.queue(() => this.target.hget(name, field));
  }

  hdel(name: string, ...fields: string[]): this {
    return this.queue(() => this.target.hdel(name, ...fields));
  }

  lpush(name: string, ...values: RedisValue[]): this {
    return this.queue(() => this.target.lpush(name, ...values));
  }

  rpush(name: string, ...values: RedisValue[]): this {
    return this.queue(() => this.target.rpush(name, ...values));
  }

  sadd(name: string, ...values: RedisValue[]): this {
    return this.queue(() => this.target.sadd(name, ...values));
  }

  srem(name: string, ...values: RedisValue[]): this {
    return this.queue(() => this.target.srem(name, ...values));
  }

  zadd(name: string, members: Record<string, number>): this {
    return this.queue(() => this.target.zadd(name, members));
  }

  zrem(name: string, ...members: string[]): this {
    return this.queue(() => this.target.zrem(name, ...members));
  }

  publish(channel: string, message: string): this {
    return this.queue(() => this.target.publish(channel, message));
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
