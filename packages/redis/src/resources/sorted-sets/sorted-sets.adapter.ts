import type { CommandHost } from '../../internal/command-base.js';
import type { Mixin } from '../../internal/mixin.js';
import type { ScanOptions } from '../../ports/redis.types.js';
import { guarded, toCacheError } from '../../internal/error-mapping.js';
import { parseScored } from '../../internal/replies.js';
import type { SortedSetsPort } from './sorted-sets.port.js';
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

function boundOf(value: ZBound): string {
  return String(value);
}

function countArguments(options: ZMoveOptions): string[] {
  return options.count === undefined ? [] : ['COUNT', String(options.count)];
}

function movedMembers(reply: unknown): ScoredMember[] | null {
  return reply === null ? null : parseScored(reply);
}

export function SortedSetsMixin<TBase extends CommandHost>(Base: TBase): Mixin<TBase, SortedSetsPort> {
  class SortedSetsCommands extends Base implements SortedSetsPort {
    async zadd(name: string, members: Record<string, number>, options: ZAddOptions & { incr: true }): Promise<number | null>;
    async zadd(name: string, members: Record<string, number>, options?: ZAddOptions): Promise<number>;
    async zadd(name: string, members: Record<string, number>, options: ZAddOptions = {}): Promise<number | null> {
      const flags: string[] = [];
      if (options.nx === true) flags.push('NX');
      if (options.xx === true) flags.push('XX');
      if (options.gt === true) flags.push('GT');
      if (options.lt === true) flags.push('LT');
      if (options.ch === true) flags.push('CH');
      if (options.incr === true) flags.push('INCR');
      const pairs = Object.entries(members).flatMap(([member, score]) => [String(score), member]);
      if (pairs.length === 0) return options.incr === true ? null : 0;
      return guarded(async () => {
        const reply = await this.connection.writer.call('ZADD', name, ...flags, ...pairs);
        return reply === null ? null : Number(reply);
      });
    }

    async zincrby(name: string, amount: number, member: string): Promise<number> {
      return guarded(async () => Number(await this.connection.writer.zincrby(name, amount, member)));
    }

    async zcard(name: string): Promise<number> {
      return guarded(() => this.connection.reader.zcard(name));
    }

    async zcount(name: string, min: ZBound, max: ZBound): Promise<number> {
      return guarded(() => this.connection.reader.zcount(name, boundOf(min), boundOf(max)));
    }

    async zscore(name: string, member: string): Promise<number | null> {
      return guarded(async () => {
        const score = await this.connection.reader.zscore(name, member);
        return score === null ? null : Number(score);
      });
    }

    async zrank(name: string, member: string): Promise<number | null> {
      return guarded(() => this.connection.reader.zrank(name, member));
    }

    async zrem(name: string, ...members: string[]): Promise<number> {
      if (members.length === 0) return 0;
      return guarded(() => this.connection.writer.zrem(name, ...members));
    }

    async zpopmax(name: string, count?: number): Promise<ScoredMember[]> {
      return guarded(async () =>
        parseScored(await this.connection.writer.call('ZPOPMAX', name, ...(count === undefined ? [] : [String(count)]))),
      );
    }

    async zpopmin(name: string, count?: number): Promise<ScoredMember[]> {
      return guarded(async () =>
        parseScored(await this.connection.writer.call('ZPOPMIN', name, ...(count === undefined ? [] : [String(count)]))),
      );
    }

    async zrange<O extends ZRangeOptions = object>(
      name: string,
      start: ZBound,
      end: ZBound,
      options?: O,
    ): Promise<ZRangeResult<O>> {
      const resolved: ZRangeOptions = options ?? {};
      const args: string[] = [name, boundOf(start), boundOf(end)];
      if (resolved.byScore === true) args.push('BYSCORE');
      if (resolved.byLex === true) args.push('BYLEX');
      if (resolved.desc === true) args.push('REV');
      if (resolved.offset !== undefined && resolved.count !== undefined) {
        args.push('LIMIT', String(resolved.offset), String(resolved.count));
      }
      return this.rangeCommand('ZRANGE', args, resolved.withScores === true);
    }

    async zrevrange<O extends { withScores?: boolean } = object>(
      name: string,
      start: number,
      end: number,
      options?: O,
    ): Promise<ZRangeResult<O>> {
      return this.rangeCommand('ZRANGE', [name, String(start), String(end), 'REV'], options?.withScores === true);
    }

    async zrangebyscore<O extends { offset?: number; count?: number; withScores?: boolean } = object>(
      name: string,
      min: ZBound,
      max: ZBound,
      options?: O,
    ): Promise<ZRangeResult<O>> {
      const args = [name, boundOf(min), boundOf(max), 'BYSCORE'];
      if (options?.offset !== undefined && options.count !== undefined) {
        args.push('LIMIT', String(options.offset), String(options.count));
      }
      return this.rangeCommand('ZRANGE', args, options?.withScores === true);
    }

    async zunion<O extends ZCombineOptions = object>(
      keys: string[] | Record<string, number>,
      options?: O,
    ): Promise<ZRangeResult<O>> {
      return this.combine('ZUNION', keys, options);
    }

    async zinter<O extends ZCombineOptions = object>(
      keys: string[] | Record<string, number>,
      options?: O,
    ): Promise<ZRangeResult<O>> {
      return this.combine('ZINTER', keys, options);
    }

    private combine<O extends ZCombineOptions>(
      command: 'ZUNION' | 'ZINTER',
      keys: string[] | Record<string, number>,
      options?: O,
    ): Promise<ZRangeResult<O>> {
      const names = Array.isArray(keys) ? keys : Object.keys(keys);
      const args: string[] = [String(names.length), ...names];
      if (!Array.isArray(keys)) args.push('WEIGHTS', ...Object.values(keys).map(String));
      if (options?.aggregate !== undefined) args.push('AGGREGATE', options.aggregate);
      return this.rangeCommand(command, args, options?.withScores === true);
    }

    private rangeCommand<O>(
      command: string,
      args: string[],
      withScores: boolean,
    ): Promise<ZRangeResult<O & { withScores?: boolean }>> {
      return guarded(async () => {
        const reply = await this.connection.reader.call(command, ...args, ...(withScores ? ['WITHSCORES'] : []));
        return (withScores ? parseScored(reply) : reply) as ZRangeResult<O & { withScores?: boolean }>;
      });
    }

    async *zscanIter(name: string, options: ScanOptions = {}): AsyncIterable<ScoredMember> {
      const stream = this.connection.reader.zscanStream(name, { match: options.match, count: options.count });
      try {
        for await (const page of stream) yield* parseScored(page);
      } catch (error) {
        throw toCacheError(error);
      }
    }

    async zmove(
      source: string,
      destination: string,
      selection: ZEnd | ZScoreRange,
      options: ZMoveOptions = {},
    ): Promise<ScoredMember[] | null> {
      const picked = typeof selection === 'string' ? [selection] : ['BYSCORE', boundOf(selection.min), boundOf(selection.max)];
      const args = [source, destination, ...picked, ...countArguments(options)];
      return guarded(async () => movedMembers(await this.connection.writer.call('ZMOVE', ...args)));
    }

    async bzmove(
      source: string,
      destination: string,
      end: ZEnd,
      timeoutSeconds: number,
      options: ZMoveOptions = {},
    ): Promise<ScoredMember[] | null> {
      const args = [source, destination, end, String(timeoutSeconds), ...countArguments(options)];
      return guarded(async () =>
        this.connection.blocking(async (client) => movedMembers(await client.call('BZMOVE', ...args))),
      );
    }

    async zmovemember(
      source: string,
      destination: string,
      members: string[],
      options: ZMoveMemberOptions = {},
    ): Promise<ScoredMember[] | null> {
      if (members.length === 0) return null;
      const flags = [...(options.nx === true ? ['NX'] : []), ...(options.xx === true ? ['XX'] : [])];
      const args = [source, destination, ...flags, 'MEMBERS', String(members.length), ...members];
      return guarded(async () => movedMembers(await this.connection.writer.call('ZMOVEMEMBER', ...args)));
    }
  }
  return SortedSetsCommands;
}
