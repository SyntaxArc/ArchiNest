
export type RedisValue = string | number | Buffer;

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
