import type { RedisValue } from '../../ports/redis.types.js';
import type { ListBatch, ListSide } from './lists.types.js';

export abstract class ListsPort {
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
  abstract lmovem(source: string, destination: string, from: ListSide, to: ListSide, batch?: ListBatch): Promise<string[] | null>;
  abstract blmovem(
    source: string,
    destination: string,
    from: ListSide,
    to: ListSide,
    timeoutSeconds: number,
    batch?: ListBatch,
  ): Promise<string[] | null>;
}
