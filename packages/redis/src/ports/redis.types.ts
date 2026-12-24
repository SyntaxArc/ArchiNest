import type { SetOptions } from '../resources/strings/strings.types.js';

export type RedisValue = string | number;

export interface ScanOptions {
  match?: string;
  count?: number;
  type?: string;
}

export interface ScanPage {
  cursor: string;
  items: string[];
}

export type RedisHealthStatus = 'up' | 'down';

export interface RedisHealthDetail {
  status: RedisHealthStatus;
  mode?: string;
  latencyMs?: number;
  message?: string;
  code?: string;
}

export type RedisHealthResult = Record<string, RedisHealthDetail>;

export interface ClientListOptions {
  type?: 'normal' | 'master' | 'replica' | 'pubsub';
  ids?: (string | number)[];
}

export interface SketchOptions {
  cellSize?: 1 | 2 | 4 | 8;
}

export interface RedisPipeline {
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
  exec(): Promise<unknown[]>;
}
