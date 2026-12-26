import { globMatcher } from '../../internal/glob.js';
import type { Mixin } from '../../internal/mixin.js';
import type { MockHost } from '../../mocks/mock-base.js';
import type { ScanOptions } from '../../ports/redis.types.js';
import { replyError, resolveRange } from '../../mocks/mock-store.js';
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

interface ScoreBound {
  value: number;
  exclusive: boolean;
}

function parseScoreBound(bound: ZBound): ScoreBound {
  if (typeof bound === 'number') return { value: bound, exclusive: false };
  const exclusive = bound.startsWith('(');
  const text = exclusive ? bound.slice(1) : bound;
  const lowered = text.toLowerCase();
  if (lowered === '-inf') return { value: Number.NEGATIVE_INFINITY, exclusive };
  if (lowered === '+inf' || lowered === 'inf') return { value: Number.POSITIVE_INFINITY, exclusive };
  const value = Number(text);
  if (Number.isNaN(value)) throw replyError('ZRANGE', 'ERR min or max is not a float');
  return { value, exclusive };
}

function inScoreRange(score: number, min: ScoreBound, max: ScoreBound): boolean {
  const aboveMin = min.exclusive ? score > min.value : score >= min.value;
  const belowMax = max.exclusive ? score < max.value : score <= max.value;
  return aboveMin && belowMax;
}

function inLexRange(member: string, min: string, max: string): boolean {
  const check = (bound: string, isMin: boolean): boolean => {
    if (bound === '-') return isMin;
    if (bound === '+') return !isMin;
    const exclusive = bound.startsWith('(');
    const text = bound.slice(1);
    if (isMin) return exclusive ? member > text : member >= text;
    return exclusive ? member < text : member <= text;
  };
  return check(min, true) && check(max, false);
}

function compareScored(left: ScoredMember, right: ScoredMember): number {
  if (left.score !== right.score) return left.score - right.score;
  return left.member < right.member ? -1 : left.member > right.member ? 1 : 0;
}

export function SortedSetsMockMixin<TBase extends MockHost>(Base: TBase): Mixin<TBase, SortedSetsPort> {
  class SortedSetsMockCommands extends Base implements SortedSetsPort {
    private sorted(name: string, command: string): ScoredMember[] {
      const zset = this.store.read(name, 'zset', command);
      if (zset === undefined) return [];
      return [...zset].map(([member, score]) => ({ member, score })).sort(compareScored);
    }

    private checkZadd(entries: [string, number][], options: ZAddOptions): void {
      if (options.nx === true && options.xx === true) {
        throw replyError('ZADD', 'ERR XX and NX options at the same time are not compatible');
      }
      if ([options.gt, options.lt, options.nx].filter((flag) => flag === true).length > 1) {
        throw replyError('ZADD', 'ERR GT, LT, and/or NX options at the same time are not compatible');
      }
      if (options.incr === true && entries.length > 1) {
        throw replyError('ZADD', 'ERR INCR option supports a single increment-element pair');
      }
    }

    private accepts(previous: number | undefined, score: number, options: ZAddOptions): boolean {
      if (previous === undefined) return options.xx !== true;
      if (options.nx === true) return false;
      if (options.gt === true && score <= previous) return false;
      return options.lt !== true || score < previous;
    }

    async zadd(name: string, members: Record<string, number>, options: ZAddOptions & { incr: true }): Promise<number | null>;
    async zadd(name: string, members: Record<string, number>, options?: ZAddOptions): Promise<number>;
    async zadd(name: string, members: Record<string, number>, options: ZAddOptions = {}): Promise<number | null> {
      const entries = Object.entries(members);
      if (entries.length === 0) return options.incr === true ? null : 0;
      this.checkZadd(entries, options);
      const zset = this.store.obtain(name, 'zset', 'ZADD', () => new Map<string, number>());
      let added = 0;
      let changed = 0;
      let incremented: number | null = null;
      for (const [member, given] of entries) {
        const previous = zset.get(member);
        const score = options.incr === true ? (previous ?? 0) + given : given;
        if (!this.accepts(previous, score, options)) continue;
        if (previous === undefined) added += 1;
        if (previous !== score) changed += 1;
        incremented = score;
        zset.set(member, score);
      }
      this.store.dropIfEmpty(name);
      this.store.wake();
      if (options.incr === true) return incremented;
      return options.ch === true ? changed : added;
    }

    async zincrby(name: string, amount: number, member: string): Promise<number> {
      const zset = this.store.obtain(name, 'zset', 'ZINCRBY', () => new Map<string, number>());
      const next = (zset.get(member) ?? 0) + amount;
      zset.set(member, next);
      this.store.wake();
      return next;
    }

    async zcard(name: string): Promise<number> {
      return this.store.read(name, 'zset', 'ZCARD')?.size ?? 0;
    }

    async zcount(name: string, min: ZBound, max: ZBound): Promise<number> {
      const [low, high] = [parseScoreBound(min), parseScoreBound(max)];
      return this.sorted(name, 'ZCOUNT').filter((entry) => inScoreRange(entry.score, low, high)).length;
    }

    async zscore(name: string, member: string): Promise<number | null> {
      return this.store.read(name, 'zset', 'ZSCORE')?.get(member) ?? null;
    }

    async zrank(name: string, member: string): Promise<number | null> {
      const index = this.sorted(name, 'ZRANK').findIndex((entry) => entry.member === member);
      return index === -1 ? null : index;
    }

    async zrem(name: string, ...members: string[]): Promise<number> {
      const zset = this.store.read(name, 'zset', 'ZREM');
      if (zset === undefined) return 0;
      const removed = members.filter((member) => zset.delete(member)).length;
      this.store.dropIfEmpty(name);
      return removed;
    }

    private popEdge(name: string, count: number | undefined, fromTop: boolean): ScoredMember[] {
      const ordered = this.sorted(name, fromTop ? 'ZPOPMAX' : 'ZPOPMIN');
      const picked = (fromTop ? ordered.reverse() : ordered).slice(0, count ?? 1);
      const zset = this.store.read(name, 'zset', 'ZPOP');
      for (const entry of picked) zset?.delete(entry.member);
      this.store.dropIfEmpty(name);
      return picked;
    }

    async zpopmax(name: string, count?: number): Promise<ScoredMember[]> {
      return this.popEdge(name, count, true);
    }

    async zpopmin(name: string, count?: number): Promise<ScoredMember[]> {
      return this.popEdge(name, count, false);
    }

    private shape<O extends { withScores?: boolean }>(entries: ScoredMember[], options?: O): ZRangeResult<O> {
      return (options?.withScores === true ? entries : entries.map((entry) => entry.member)) as ZRangeResult<O>;
    }

    private limit<T>(items: T[], offset?: number, count?: number): T[] {
      if (offset === undefined || count === undefined) return items;
      return count < 0 ? items.slice(offset) : items.slice(offset, offset + count);
    }

    async zrange<O extends ZRangeOptions = object>(
      name: string,
      start: ZBound,
      end: ZBound,
      options?: O,
    ): Promise<ZRangeResult<O>> {
      const resolved: ZRangeOptions = options ?? {};
      const ascending = this.sorted(name, 'ZRANGE');
      let selected: ScoredMember[];
      if (resolved.byScore === true) {
        const [first, second] = resolved.desc === true ? [end, start] : [start, end];
        const [min, max] = [parseScoreBound(first), parseScoreBound(second)];
        const inRange = ascending.filter((entry) => inScoreRange(entry.score, min, max));
        selected = resolved.desc === true ? inRange.reverse() : inRange;
      } else if (resolved.byLex === true) {
        const [first, second] = resolved.desc === true ? [String(end), String(start)] : [String(start), String(end)];
        const inRange = ascending.filter((entry) => inLexRange(entry.member, first, second));
        selected = resolved.desc === true ? inRange.reverse() : inRange;
      } else {
        const ordered = resolved.desc === true ? [...ascending].reverse() : ascending;
        const range = resolveRange(Number(start), Number(end), ordered.length);
        selected = range === null ? [] : ordered.slice(range[0], range[1] + 1);
      }
      return this.shape<O>(this.limit(selected, resolved.offset, resolved.count), options);
    }

    async zrevrange<O extends { withScores?: boolean } = object>(
      name: string,
      start: number,
      end: number,
      options?: O,
    ): Promise<ZRangeResult<O>> {
      return this.zrange(name, start, end, { desc: true, withScores: options?.withScores }) as Promise<ZRangeResult<O>>;
    }

    async zrangebyscore<O extends { offset?: number; count?: number; withScores?: boolean } = object>(
      name: string,
      min: ZBound,
      max: ZBound,
      options?: O,
    ): Promise<ZRangeResult<O>> {
      return this.zrange(name, min, max, { ...options, byScore: true }) as Promise<ZRangeResult<O>>;
    }

    private combine<O extends ZCombineOptions>(
      command: string,
      keys: string[] | Record<string, number>,
      options: O | undefined,
      intersect: boolean,
    ): ZRangeResult<O> {
      const weights = Array.isArray(keys) ? Object.fromEntries(keys.map((key) => [key, 1])) : keys;
      const names = Object.keys(weights);
      const aggregate = options?.aggregate ?? 'SUM';
      const totals = new Map<string, { score: number; seen: number }>();
      for (const key of names) {
        const weight = weights[key] as number;
        const zset = this.store.read(key, 'zset', command);
        for (const [member, raw] of zset ?? []) {
          const score = aggregate === 'COUNT' ? weight : raw * weight;
          const current = totals.get(member);
          if (current === undefined) {
            totals.set(member, { score, seen: 1 });
          } else {
            const merged =
              aggregate === 'MIN'
                ? Math.min(current.score, score)
                : aggregate === 'MAX'
                  ? Math.max(current.score, score)
                  : current.score + score;
            totals.set(member, { score: merged, seen: current.seen + 1 });
          }
        }
      }
      const entries = [...totals]
        .filter(([, total]) => !intersect || total.seen === names.length)
        .map(([member, total]) => ({ member, score: total.score }))
        .sort(compareScored);
      return this.shape(entries, options);
    }

    async zunion<O extends ZCombineOptions = object>(
      keys: string[] | Record<string, number>,
      options?: O,
    ): Promise<ZRangeResult<O>> {
      return this.combine('ZUNION', keys, options, false);
    }

    async zinter<O extends ZCombineOptions = object>(
      keys: string[] | Record<string, number>,
      options?: O,
    ): Promise<ZRangeResult<O>> {
      return this.combine('ZINTER', keys, options, true);
    }

    async *zscanIter(name: string, options: ScanOptions = {}): AsyncIterable<ScoredMember> {
      const matches = globMatcher(options.match ?? '*');
      yield* this.sorted(name, 'ZSCAN').filter((entry) => matches(entry.member));
    }

    private select(source: ScoredMember[], selection: ZEnd | ZScoreRange, count: number | undefined): ScoredMember[] {
      if (selection === 'MIN') return source.slice(0, count ?? 1);
      if (selection === 'MAX') return [...source].reverse().slice(0, count ?? 1);
      const [min, max] = [parseScoreBound(selection.min), parseScoreBound(selection.max)];
      return source.filter((entry) => inScoreRange(entry.score, min, max)).slice(0, count);
    }

    private transfer(source: string, destination: string, picked: ScoredMember[]): ScoredMember[] | undefined {
      if (picked.length === 0) return undefined;
      const from = this.store.read(source, 'zset', 'ZMOVE');
      const to = this.store.obtain(destination, 'zset', 'ZMOVE', () => new Map<string, number>());
      for (const { member, score } of picked) {
        from?.delete(member);
        to.set(member, score);
      }
      this.store.dropIfEmpty(source);
      this.store.wake();
      return picked;
    }

    private moveSelected(
      source: string,
      destination: string,
      selection: ZEnd | ZScoreRange,
      count: number | undefined,
    ): ScoredMember[] | undefined {
      const ordered = this.sorted(source, 'ZMOVE');
      if (ordered.length === 0) return undefined;
      this.store.read(destination, 'zset', 'ZMOVE');
      if (source === destination) return undefined;
      return this.transfer(source, destination, this.select(ordered, selection, count));
    }

    private checkCount(count: number | undefined): void {
      if (count !== undefined && count <= 0) throw replyError('ZMOVE', 'ERR count should be greater than 0');
    }

    async zmove(
      source: string,
      destination: string,
      selection: ZEnd | ZScoreRange,
      options: ZMoveOptions = {},
    ): Promise<ScoredMember[] | null> {
      this.checkCount(options.count);
      return this.moveSelected(source, destination, selection, options.count) ?? null;
    }

    async bzmove(
      source: string,
      destination: string,
      end: ZEnd,
      timeoutSeconds: number,
      options: ZMoveOptions = {},
    ): Promise<ScoredMember[] | null> {
      this.checkCount(options.count);
      const attempt = (): ScoredMember[] | undefined => this.moveSelected(source, destination, end, options.count);
      return (await this.store.waitFor(attempt, timeoutSeconds * 1000)) ?? null;
    }

    async zmovemember(
      source: string,
      destination: string,
      members: string[],
      options: ZMoveMemberOptions = {},
    ): Promise<ScoredMember[] | null> {
      if (options.nx === true && options.xx === true) throw replyError('ZMOVEMEMBER', 'ERR syntax error');
      const from = this.store.read(source, 'zset', 'ZMOVEMEMBER');
      if (from === undefined) return null;
      const to = this.store.read(destination, 'zset', 'ZMOVEMEMBER');
      if (source === destination) return null;
      const picked = [...new Set(members)].flatMap((member) => {
        const score = from.get(member);
        const isPresent = to?.has(member) === true;
        const isAllowed = (options.nx !== true || !isPresent) && (options.xx !== true || isPresent);
        return score === undefined || !isAllowed ? [] : [{ member, score }];
      });
      return this.transfer(source, destination, picked) ?? null;
    }
  }
  return SortedSetsMockCommands;
}
