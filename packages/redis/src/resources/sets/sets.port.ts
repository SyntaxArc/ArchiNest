import type { RedisValue, ScanOptions, ScanPage } from '../../ports/redis.types.js';

export abstract class SetsPort {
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
}
