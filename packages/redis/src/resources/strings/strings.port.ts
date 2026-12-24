import type { RedisValue } from '../../ports/redis.types.js';
import type { BitRangeOptions, IncrExOptions, IncrExResult, SetOptions } from './strings.types.js';

export abstract class StringsPort {
  abstract get(key: string): Promise<string | null>;
  abstract getBuffer(key: string): Promise<Buffer | null>;
  abstract set(key: string, value: RedisValue, options: SetOptions & { get: true }): Promise<string | null>;
  abstract set(key: string, value: RedisValue, options?: SetOptions): Promise<boolean>;
  abstract getSet(key: string, value: RedisValue): Promise<string | null>;
  abstract getDel(key: string): Promise<string | null>;
  abstract mget(...keys: string[]): Promise<(string | null)[]>;
  abstract mset(mapping: Record<string, RedisValue>): Promise<boolean>;
  abstract append(key: string, value: RedisValue): Promise<number>;
  abstract incrBy(key: string, amount?: number): Promise<number>;
  abstract decrBy(key: string, amount?: number): Promise<number>;
  abstract incrByFloat(key: string, amount: number): Promise<number>;
  abstract increx(key: string, options?: IncrExOptions): Promise<IncrExResult>;
  abstract bitRangeIntArray(key: string, start: number, end: number, options?: BitRangeOptions): Promise<number[]>;
}
