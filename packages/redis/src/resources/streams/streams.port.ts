import type { RedisValue } from '../../ports/redis.types.js';
import type {
  StreamBatch,
  StreamEntry,
  XAddOptions,
  XAutoClaimResult,
  XGroupCreateOptions,
  XPendingEntry,
  XPendingRangeOptions,
  XPendingSummary,
  XReadGroupOptions,
  XReadOptions,
} from './streams.types.js';

export abstract class StreamsPort {
  abstract xadd(stream: string, fields: Record<string, RedisValue>, options?: XAddOptions): Promise<string>;
  abstract xlen(stream: string): Promise<number>;
  abstract xrange(stream: string, start?: string, end?: string, count?: number): Promise<StreamEntry[]>;
  abstract xrevrange(stream: string, end?: string, start?: string, count?: number): Promise<StreamEntry[]>;
  abstract xtrim(stream: string, maxLen: number, approximate?: boolean): Promise<number>;
  abstract xdel(stream: string, ...ids: string[]): Promise<number>;
  abstract xread(streams: Record<string, string>, options?: XReadOptions): Promise<StreamBatch[]>;
  abstract xreadgroup(
    group: string,
    consumer: string,
    streams: Record<string, string>,
    options?: XReadGroupOptions,
  ): Promise<StreamBatch[]>;
  abstract xgroupCreate(stream: string, group: string, id?: string, options?: XGroupCreateOptions): Promise<boolean>;
  abstract xgroupDestroy(stream: string, group: string): Promise<boolean>;
  abstract xack(stream: string, group: string, ...ids: string[]): Promise<number>;
  abstract xpending(stream: string, group: string): Promise<XPendingSummary>;
  abstract xpendingRange(stream: string, group: string, options?: XPendingRangeOptions): Promise<XPendingEntry[]>;
  abstract xclaim(
    stream: string,
    group: string,
    consumer: string,
    minIdleTime: number,
    ids: string[],
  ): Promise<StreamEntry[]>;
  abstract xautoclaim(
    stream: string,
    group: string,
    consumer: string,
    minIdleTime: number,
    start?: string,
    count?: number,
  ): Promise<XAutoClaimResult>;
}
