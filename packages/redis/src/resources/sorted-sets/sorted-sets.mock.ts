import { globMatcher } from '../../internal/glob.js';
import type { ScanOptions } from '../../ports/redis.types.js';
import { replyError, resolveRange } from '../../mocks/mock-store.js';
import type { MockStore } from '../../mocks/mock-store.js';
import { SortedSetsPort } from './sorted-sets.port.js';
import type {
  ScoredMember,
  ZAddOptions,
  ZBound,
  ZCombineOptions,
  ZRangeOptions,
  ZRangeResult,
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

export class SortedSetsMock extends SortedSetsPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  private sorted(name: string, command: string): ScoredMember[] {
    const zset = this.store.read(name, 'zset', command);
    if (zset === undefined) return [];
    return [...zset].map(([member, score]) => ({ member, score })).sort(compareScored);
  }

  async zadd(name: string, members: Record<string, number>, options: ZAddOptions = {}): Promise<number> {
    const entries = Object.entries(members);
    if (entries.length === 0) return 0;
    const zset = this.store.obtain(name, 'zset', 'ZADD', () => new Map<string, number>());
    let added = 0;
    let changed = 0;
    for (const [member, score] of entries) {
      const previous = zset.get(member);
      if (previous === undefined) {
        if (options.xx === true) continue;
        zset.set(member, score);
        added += 1;
        changed += 1;
        continue;
      }
      if (options.nx === true) continue;
      if (options.gt === true && score <= previous) continue;
      if (options.lt === true && score >= previous) continue;
      if (score !== previous) changed += 1;
      zset.set(member, score);
    }
    this.store.dropIfEmpty(name);
    return options.ch === true ? changed : added;
  }

  async zincrby(name: string, amount: number, member: string): Promise<number> {
    const zset = this.store.obtain(name, 'zset', 'ZINCRBY', () => new Map<string, number>());
    const next = (zset.get(member) ?? 0) + amount;
    zset.set(member, next);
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
        const score = raw * weight;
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
}
