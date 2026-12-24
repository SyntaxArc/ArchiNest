import type { ScanOptions } from '../../ports/redis.types.js';
import type {
  ScoredMember,
  ZAddOptions,
  ZBound,
  ZCombineOptions,
  ZEnd,
  ZMoveMemberOptions,
  ZMoveOptions,
  ZRangeOptions,
  ZRangeResult,
  ZScoreRange,
} from './sorted-sets.types.js';

export abstract class SortedSetsPort {
  abstract zadd(
    name: string,
    members: Record<string, number>,
    options: ZAddOptions & { incr: true },
  ): Promise<number | null>;
  abstract zadd(name: string, members: Record<string, number>, options?: ZAddOptions): Promise<number>;
  abstract zincrby(name: string, amount: number, member: string): Promise<number>;
  abstract zcard(name: string): Promise<number>;
  abstract zcount(name: string, min: ZBound, max: ZBound): Promise<number>;
  abstract zscore(name: string, member: string): Promise<number | null>;
  abstract zrank(name: string, member: string): Promise<number | null>;
  abstract zrem(name: string, ...members: string[]): Promise<number>;
  abstract zpopmax(name: string, count?: number): Promise<ScoredMember[]>;
  abstract zpopmin(name: string, count?: number): Promise<ScoredMember[]>;
  abstract zrange<O extends ZRangeOptions = object>(
    name: string,
    start: ZBound,
    end: ZBound,
    options?: O,
  ): Promise<ZRangeResult<O>>;
  abstract zrevrange<O extends { withScores?: boolean } = object>(
    name: string,
    start: number,
    end: number,
    options?: O,
  ): Promise<ZRangeResult<O>>;
  abstract zrangebyscore<O extends { offset?: number; count?: number; withScores?: boolean } = object>(
    name: string,
    min: ZBound,
    max: ZBound,
    options?: O,
  ): Promise<ZRangeResult<O>>;
  abstract zunion<O extends ZCombineOptions = object>(
    keys: string[] | Record<string, number>,
    options?: O,
  ): Promise<ZRangeResult<O>>;
  abstract zinter<O extends ZCombineOptions = object>(
    keys: string[] | Record<string, number>,
    options?: O,
  ): Promise<ZRangeResult<O>>;
  abstract zscanIter(name: string, options?: ScanOptions): AsyncIterable<ScoredMember>;
  abstract zmove(
    source: string,
    destination: string,
    selection: ZEnd | ZScoreRange,
    options?: ZMoveOptions,
  ): Promise<ScoredMember[] | null>;
  abstract bzmove(
    source: string,
    destination: string,
    end: ZEnd,
    timeoutSeconds: number,
    options?: ZMoveOptions,
  ): Promise<ScoredMember[] | null>;
  abstract zmovemember(
    source: string,
    destination: string,
    members: string[],
    options?: ZMoveMemberOptions,
  ): Promise<ScoredMember[] | null>;
}
