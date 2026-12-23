import type { RedisValue } from '../../ports/redis.types.js';

export abstract class ArraysPort {
  abstract arset(name: string, index: number, ...values: RedisValue[]): Promise<number>;
  abstract arget(name: string, index: number): Promise<string | null>;
  abstract arlen(name: string): Promise<number>;
  abstract ardel(name: string, ...indices: number[]): Promise<number>;
  abstract arring(name: string, size: number, ...values: RedisValue[]): Promise<number>;
}
