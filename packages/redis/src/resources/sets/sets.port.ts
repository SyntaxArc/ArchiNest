import type { RedisValue, ScanOptions, ScanPage } from '../../ports/redis.types.js';
import type { MemberExpireOptions, SetAddExpiryOptions, SetCardOptions, SetUnionCardOptions } from './sets.types.js';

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
  abstract saddex(name: string, members: RedisValue[], options?: SetAddExpiryOptions): Promise<boolean>;
  abstract sexpire(name: string, seconds: number, members: RedisValue[], options?: MemberExpireOptions): Promise<number[]>;
  abstract spexpire(name: string, milliseconds: number, members: RedisValue[], options?: MemberExpireOptions): Promise<number[]>;
  abstract sexpireat(name: string, unixSeconds: number, members: RedisValue[], options?: MemberExpireOptions): Promise<number[]>;
  abstract spexpireat(name: string, unixMilliseconds: number, members: RedisValue[], options?: MemberExpireOptions): Promise<number[]>;
  abstract sttl(name: string, ...members: RedisValue[]): Promise<number[]>;
  abstract spttl(name: string, ...members: RedisValue[]): Promise<number[]>;
  abstract sexpiretime(name: string, ...members: RedisValue[]): Promise<number[]>;
  abstract spexpiretime(name: string, ...members: RedisValue[]): Promise<number[]>;
  abstract spersist(name: string, ...members: RedisValue[]): Promise<number[]>;
  abstract sdiffcard(keys: string[], options?: SetCardOptions): Promise<number>;
  abstract sunioncard(keys: string[], options?: SetUnionCardOptions): Promise<number>;
}
