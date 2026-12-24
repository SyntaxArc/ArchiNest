import type { RedisValue, ScanOptions } from '../../ports/redis.types.js';

export abstract class HashesPort {
  abstract hset(name: string, field: string, value: RedisValue): Promise<number>;
  abstract hset(name: string, mapping: Record<string, RedisValue>): Promise<number>;
  abstract hget(name: string, field: string): Promise<string | null>;
  abstract hgetBuffer(name: string, field: string): Promise<Buffer | null>;
  abstract hmget(name: string, ...fields: string[]): Promise<(string | null)[]>;
  abstract hgetall(name: string): Promise<Record<string, string>>;
  abstract hdel(name: string, ...fields: string[]): Promise<number>;
  abstract hexists(name: string, field: string): Promise<boolean>;
  abstract hkeys(name: string): Promise<string[]>;
  abstract hvals(name: string): Promise<string[]>;
  abstract hlen(name: string): Promise<number>;
  abstract hincrBy(name: string, field: string, amount?: number): Promise<number>;
  abstract hscanIter(name: string, options?: ScanOptions): AsyncIterable<[string, string]>;
}
