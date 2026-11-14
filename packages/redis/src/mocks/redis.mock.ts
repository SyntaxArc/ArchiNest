import { RedisConfigSection, RedisMode } from '../config/redis.section.js';
import { CacheError, CacheWrongTypeError } from '../errors/cache.errors.js';
import { toCacheError } from '../errors/redis-error.mapper.js';
import { globMatcher } from '../internal/glob.js';
import { validateIncrEx } from '../internal/increx.js';
import { keySlot } from '../internal/key-slot.js';
import { RedisPort } from '../ports/redis.port.js';
import type {
  ClusterNodeInfo,
  ClusterSlotRange,
  IncrExOptions,
  IncrExResult,
  PubSubHandler,
  RedisHealthResult,
  RedisPipeline,
  RedisSubscription,
  RedisValue,
  ScanOptions,
  ScanPage,
  ScoredMember,
  SetOptions,
  TypeName,
  ZAddOptions,
  ZBound,
  ZCombineOptions,
  ZRangeOptions,
  ZRangeResult,
} from '../ports/redis.port.js';
import { MockPipeline } from './mock-pipeline.js';

interface Values {
  string: string;
  hash: Map<string, string>;
  list: string[];
  set: Set<string>;
  zset: Map<string, number>;
}

type Stored = { [K in keyof Values]: { kind: K; value: Values[K] } }[keyof Values];

interface Slot {
  data: Stored;
  expiresAt: number | null;
}

interface Listener {
  patterns: string[];
  channels: string[];
  handler: PubSubHandler;
}

export interface RedisMockOptions {
  config?: RedisConfigSection;
  now?: () => number;
}

const INTEGER = /^-?\d+$/;

function wrongType(command: string): CacheWrongTypeError {
  return new CacheWrongTypeError({
    command,
    error: 'WRONGTYPE Operation against a key holding the wrong kind of value',
  });
}

function replyError(command: string, message: string): CacheError {
  return new CacheError({ command, error: message });
}

function resolveRange(start: number, end: number, length: number): [number, number] | null {
  let from = start < 0 ? length + start : start;
  let to = end < 0 ? length + end : end;
  if (from < 0) from = 0;
  if (to >= length) to = length - 1;
  return from > to || from >= length ? null : [from, to];
}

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

function formatFloat(value: number): string {
  return String(Number.parseFloat(value.toPrecision(15)));
}

export class RedisMock extends RedisPort {
  readonly config: RedisConfigSection;
  private readonly store = new Map<string, Slot>();
  private readonly settings = new Map<string, string>();
  private readonly listeners = new Set<Listener>();
  private readonly clock: () => number;
  private offsetMs = 0;

  constructor(options: RedisMockOptions = {}) {
    super();
    this.config = options.config ?? new RedisConfigSection();
    this.clock = options.now ?? Date.now;
  }

  now(): number {
    return this.clock() + this.offsetMs;
  }

  advanceTime(milliseconds: number): void {
    this.offsetMs += milliseconds;
  }

  get size(): number {
    this.sweep();
    return this.store.size;
  }

  private sweep(): void {
    const now = this.now();
    for (const [key, slot] of this.store) {
      if (slot.expiresAt !== null && slot.expiresAt <= now) this.store.delete(key);
    }
  }

  private slotOf(key: string): Slot | undefined {
    const slot = this.store.get(key);
    if (slot === undefined) return undefined;
    if (slot.expiresAt !== null && slot.expiresAt <= this.now()) {
      this.store.delete(key);
      return undefined;
    }
    return slot;
  }

  private read<K extends keyof Values>(key: string, kind: K, command: string): Values[K] | undefined {
    const slot = this.slotOf(key);
    if (slot === undefined) return undefined;
    if (slot.data.kind !== kind) throw wrongType(command);
    return slot.data.value as Values[K];
  }

  private obtain<K extends keyof Values>(key: string, kind: K, command: string, create: () => Values[K]): Values[K] {
    const existing = this.read(key, kind, command);
    if (existing !== undefined) return existing;
    const value = create();
    this.store.set(key, { data: { kind, value } as Stored, expiresAt: null });
    return value;
  }

  private dropIfEmpty(key: string): void {
    const slot = this.store.get(key);
    if (slot === undefined) return;
    const { data } = slot;
    const empty =
      (data.kind === 'list' && data.value.length === 0) ||
      ((data.kind === 'set' || data.kind === 'hash' || data.kind === 'zset') && data.value.size === 0);
    if (empty) this.store.delete(key);
  }

  async close(): Promise<void> {
    this.listeners.clear();
  }

  async ping(): Promise<boolean> {
    return true;
  }

  async check(key = 'redis'): Promise<RedisHealthResult> {
    return { [key]: { status: 'up', mode: this.config.MODE, latencyMs: 0 } };
  }

  async flushDb(): Promise<boolean> {
    this.store.clear();
    return true;
  }

  async configSet(name: string, value: string): Promise<boolean> {
    this.settings.set(name, value);
    return true;
  }

  async configGet(pattern = '*'): Promise<Record<string, string>> {
    const matches = globMatcher(pattern);
    return Object.fromEntries([...this.settings].filter(([name]) => matches(name)));
  }

  getPipeline(): RedisPipeline {
    return new MockPipeline(this);
  }

  private get clustered(): boolean {
    return this.config.MODE === RedisMode.Cluster;
  }

  async clusterInfo(): Promise<Record<string, string> | null> {
    if (!this.clustered) return null;
    return {
      cluster_state: 'ok',
      cluster_slots_assigned: '16384',
      cluster_slots_ok: '16384',
      cluster_slots_pfail: '0',
      cluster_slots_fail: '0',
      cluster_known_nodes: '1',
      cluster_size: '1',
    };
  }

  async clusterNodes(): Promise<ClusterNodeInfo[] | null> {
    if (!this.clustered) return null;
    return [
      {
        id: '0000000000000000000000000000000000000001',
        address: '127.0.0.1:6379',
        flags: ['myself', 'master'],
        master: null,
        linkState: 'connected',
        slots: [[0, 16383]],
      },
    ];
  }

  async clusterSlots(): Promise<ClusterSlotRange[] | null> {
    if (!this.clustered) return null;
    return [{ start: 0, end: 16383, nodes: [{ host: '127.0.0.1', port: 6379 }] }];
  }

  async clusterKeySlot(key: string): Promise<number | null> {
    return this.clustered ? keySlot(key) : null;
  }

  async clusterCountKeysInSlot(slot: number): Promise<number | null> {
    if (!this.clustered) return null;
    this.sweep();
    return [...this.store.keys()].filter((key) => keySlot(key) === slot).length;
  }

  async clusterGetKeysInSlot(slot: number, count: number): Promise<string[] | null> {
    if (!this.clustered) return null;
    this.sweep();
    return [...this.store.keys()].filter((key) => keySlot(key) === slot).slice(0, count);
  }

  async get(key: string): Promise<string | null> {
    return this.read(key, 'string', 'GET') ?? null;
  }

  async set(key: string, value: RedisValue, options: SetOptions = {}): Promise<boolean> {
    const existing = this.slotOf(key);
    if (options.nx === true && existing !== undefined) return false;
    if (options.xx === true && existing === undefined) return false;
    let expiresAt: number | null = null;
    if (options.keepTtl === true && existing !== undefined) expiresAt = existing.expiresAt;
    if (options.ex !== undefined) expiresAt = this.now() + options.ex * 1000;
    if (options.px !== undefined) expiresAt = this.now() + options.px;
    if (options.exat !== undefined) expiresAt = options.exat * 1000;
    if (options.pxat !== undefined) expiresAt = options.pxat;
    for (const amount of [options.ex, options.px]) {
      if (amount !== undefined && amount <= 0) throw replyError('SET', 'ERR invalid expire time in set');
    }
    this.store.set(key, { data: { kind: 'string', value: String(value) }, expiresAt });
    return true;
  }

  async getSet(key: string, value: RedisValue): Promise<string | null> {
    const previous = this.read(key, 'string', 'SET') ?? null;
    await this.set(key, value);
    return previous;
  }

  async getDel(key: string): Promise<string | null> {
    const previous = this.read(key, 'string', 'GETDEL') ?? null;
    this.store.delete(key);
    return previous;
  }

  async mget(...keys: string[]): Promise<(string | null)[]> {
    return keys.map((key) => {
      const slot = this.slotOf(key);
      return slot?.data.kind === 'string' ? slot.data.value : null;
    });
  }

  async mset(mapping: Record<string, RedisValue>): Promise<boolean> {
    for (const [key, value] of Object.entries(mapping)) await this.set(key, value);
    return true;
  }

  async append(key: string, value: RedisValue): Promise<number> {
    const current = this.read(key, 'string', 'APPEND') ?? '';
    const next = current + String(value);
    const slot = this.slotOf(key);
    this.store.set(key, { data: { kind: 'string', value: next }, expiresAt: slot?.expiresAt ?? null });
    return next.length;
  }

  async exists(...keys: string[]): Promise<number> {
    return keys.filter((key) => this.slotOf(key) !== undefined).length;
  }

  async delete(...keys: string[]): Promise<number> {
    let removed = 0;
    for (const key of keys) {
      if (this.slotOf(key) !== undefined) {
        this.store.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  async unlink(...keys: string[]): Promise<number> {
    return this.delete(...keys);
  }

  async keys(pattern = '*'): Promise<string[]> {
    this.sweep();
    const matches = globMatcher(pattern);
    return [...this.store.keys()].filter(matches);
  }

  async type(key: string): Promise<TypeName> {
    return this.slotOf(key)?.data.kind ?? 'none';
  }

  async ttl(key: string): Promise<number> {
    const remaining = await this.pttl(key);
    return remaining < 0 ? remaining : Math.round(remaining / 1000);
  }

  async pttl(key: string): Promise<number> {
    const slot = this.slotOf(key);
    if (slot === undefined) return -2;
    return slot.expiresAt === null ? -1 : slot.expiresAt - this.now();
  }

  async expire(key: string, seconds: number): Promise<boolean> {
    return this.pexpire(key, seconds * 1000);
  }

  async pexpire(key: string, milliseconds: number): Promise<boolean> {
    const slot = this.slotOf(key);
    if (slot === undefined) return false;
    if (milliseconds <= 0) {
      this.store.delete(key);
      return true;
    }
    slot.expiresAt = this.now() + milliseconds;
    return true;
  }

  async persist(key: string): Promise<boolean> {
    const slot = this.slotOf(key);
    if (slot === undefined || slot.expiresAt === null) return false;
    slot.expiresAt = null;
    return true;
  }

  private integerOf(key: string, command: string): number {
    const current = this.read(key, 'string', command);
    if (current === undefined) return 0;
    if (!INTEGER.test(current)) throw replyError(command, 'ERR value is not an integer or out of range');
    return Number(current);
  }

  private writeNumber(key: string, text: string): void {
    const slot = this.slotOf(key);
    this.store.set(key, { data: { kind: 'string', value: text }, expiresAt: slot?.expiresAt ?? null });
  }

  async incrBy(key: string, amount = 1): Promise<number> {
    const next = this.integerOf(key, 'INCRBY') + amount;
    this.writeNumber(key, String(next));
    return next;
  }

  async decrBy(key: string, amount = 1): Promise<number> {
    return this.incrBy(key, -amount);
  }

  async incrByFloat(key: string, amount: number): Promise<number> {
    const current = this.read(key, 'string', 'INCRBYFLOAT');
    const base = current === undefined ? 0 : Number(current);
    if (Number.isNaN(base)) throw replyError('INCRBYFLOAT', 'ERR value is not a valid float');
    const text = formatFloat(base + amount);
    this.writeNumber(key, text);
    return Number(text);
  }

  async increx(key: string, options: IncrExOptions = {}): Promise<IncrExResult> {
    validateIncrEx(options);
    const slot = this.slotOf(key);
    let current = 0;
    if (slot !== undefined) {
      if (slot.data.kind !== 'string') throw wrongType('INCREX');
      current = Number(slot.data.value);
      if (Number.isNaN(current)) throw replyError('INCREX', 'ERR value is not an integer or out of range');
    }
    let value = current + (options.byFloat ?? options.byInt ?? 1);
    if (options.uBound !== undefined && value > options.uBound) {
      value = options.saturate === true ? options.uBound : current;
    }
    if (options.lBound !== undefined && value < options.lBound) {
      value = options.saturate === true ? options.lBound : current;
    }
    const applied = value - current;
    if (slot === undefined && applied === 0) return [current, 0];
    this.writeNumber(key, formatFloat(value));
    const stored = this.store.get(key) as Slot;
    if (options.persist === true) {
      stored.expiresAt = null;
    } else {
      const expiry = this.incrExExpiry(options);
      if (expiry !== null && (options.enx !== true || stored.expiresAt === null)) stored.expiresAt = expiry;
    }
    return [value, applied];
  }

  private incrExExpiry(options: IncrExOptions): number | null {
    if (options.ex !== undefined) return this.now() + options.ex * 1000;
    if (options.px !== undefined) return this.now() + options.px;
    if (options.exat !== undefined) return options.exat * 1000;
    if (options.pxat !== undefined) return options.pxat;
    return null;
  }

  async deleteIfEquals(key: string, value: string): Promise<boolean> {
    const slot = this.slotOf(key);
    if (slot?.data.kind !== 'string' || slot.data.value !== value) return false;
    this.store.delete(key);
    return true;
  }

  async pexpireIfEquals(key: string, value: string, milliseconds: number): Promise<boolean> {
    const slot = this.slotOf(key);
    if (slot?.data.kind !== 'string' || slot.data.value !== value) return false;
    return this.pexpire(key, milliseconds);
  }

  private page(items: string[], cursor: string, options: ScanOptions): ScanPage {
    const size = options.count ?? 10;
    const ordered = [...items].sort();
    const after = cursor === '0' ? undefined : Buffer.from(cursor.slice(1), 'base64url').toString('utf8');
    const remaining = after === undefined ? ordered : ordered.filter((item) => item > after);
    const slice = remaining.slice(0, size);
    const last = slice[slice.length - 1];
    const matches = options.match === undefined ? undefined : globMatcher(options.match);
    return {
      cursor: remaining.length <= size || last === undefined ? '0' : `c${Buffer.from(last, 'utf8').toString('base64url')}`,
      items: matches === undefined ? slice : slice.filter(matches),
    };
  }

  async scan(cursor = '0', options: ScanOptions = {}): Promise<ScanPage> {
    this.sweep();
    const typed = options.type;
    const keys = [...this.store.entries()]
      .filter(([, slot]) => typed === undefined || slot.data.kind === typed)
      .map(([key]) => key);
    return this.page(keys, cursor, options);
  }

  async *scanIter(options: ScanOptions = {}): AsyncIterable<string> {
    let cursor = '0';
    do {
      const page = await this.scan(cursor, options);
      yield* page.items;
      cursor = page.cursor;
    } while (cursor !== '0');
  }

  async hset(name: string, field: string, value: RedisValue): Promise<number>;
  async hset(name: string, mapping: Record<string, RedisValue>): Promise<number>;
  async hset(name: string, fieldOrMapping: string | Record<string, RedisValue>, value?: RedisValue): Promise<number> {
    const hash = this.obtain(name, 'hash', 'HSET', () => new Map<string, string>());
    const entries =
      typeof fieldOrMapping === 'string'
        ? [[fieldOrMapping, value as RedisValue] as const]
        : Object.entries(fieldOrMapping);
    let created = 0;
    for (const [field, fieldValue] of entries) {
      if (!hash.has(field)) created += 1;
      hash.set(field, String(fieldValue));
    }
    this.dropIfEmpty(name);
    return created;
  }

  async hget(name: string, field: string): Promise<string | null> {
    return this.read(name, 'hash', 'HGET')?.get(field) ?? null;
  }

  async hmget(name: string, ...fields: string[]): Promise<(string | null)[]> {
    const hash = this.read(name, 'hash', 'HMGET');
    return fields.map((field) => hash?.get(field) ?? null);
  }

  async hgetall(name: string): Promise<Record<string, string>> {
    return Object.fromEntries(this.read(name, 'hash', 'HGETALL') ?? []);
  }

  async hdel(name: string, ...fields: string[]): Promise<number> {
    const hash = this.read(name, 'hash', 'HDEL');
    if (hash === undefined) return 0;
    const removed = fields.filter((field) => hash.delete(field)).length;
    this.dropIfEmpty(name);
    return removed;
  }

  async hexists(name: string, field: string): Promise<boolean> {
    return this.read(name, 'hash', 'HEXISTS')?.has(field) ?? false;
  }

  async hkeys(name: string): Promise<string[]> {
    return [...(this.read(name, 'hash', 'HKEYS')?.keys() ?? [])];
  }

  async hvals(name: string): Promise<string[]> {
    return [...(this.read(name, 'hash', 'HVALS')?.values() ?? [])];
  }

  async hlen(name: string): Promise<number> {
    return this.read(name, 'hash', 'HLEN')?.size ?? 0;
  }

  async hincrBy(name: string, field: string, amount = 1): Promise<number> {
    const hash = this.obtain(name, 'hash', 'HINCRBY', () => new Map<string, string>());
    const current = hash.get(field) ?? '0';
    if (!INTEGER.test(current)) throw replyError('HINCRBY', 'ERR hash value is not an integer');
    const next = Number(current) + amount;
    hash.set(field, String(next));
    return next;
  }

  async llen(name: string): Promise<number> {
    return this.read(name, 'list', 'LLEN')?.length ?? 0;
  }

  async lpush(name: string, ...values: RedisValue[]): Promise<number> {
    const list = this.obtain(name, 'list', 'LPUSH', () => []);
    for (const value of values) list.unshift(String(value));
    return list.length;
  }

  async rpush(name: string, ...values: RedisValue[]): Promise<number> {
    const list = this.obtain(name, 'list', 'RPUSH', () => []);
    for (const value of values) list.push(String(value));
    return list.length;
  }

  async lpop(name: string): Promise<string | null>;
  async lpop(name: string, count: number): Promise<string[] | null>;
  async lpop(name: string, count?: number): Promise<string | string[] | null> {
    return this.pop(name, count, 'LPOP', (list, amount) => list.splice(0, amount));
  }

  async rpop(name: string): Promise<string | null>;
  async rpop(name: string, count: number): Promise<string[] | null>;
  async rpop(name: string, count?: number): Promise<string | string[] | null> {
    return this.pop(name, count, 'RPOP', (list, amount) => list.splice(list.length - amount, amount).reverse());
  }

  private pop(
    name: string,
    count: number | undefined,
    command: string,
    take: (list: string[], amount: number) => string[],
  ): string | string[] | null {
    const list = this.read(name, 'list', command);
    if (list === undefined) return null;
    const taken = take(list, Math.min(count ?? 1, list.length));
    this.dropIfEmpty(name);
    return count === undefined ? (taken[0] ?? null) : taken;
  }

  async lrange(name: string, start: number, end: number): Promise<string[]> {
    const list = this.read(name, 'list', 'LRANGE') ?? [];
    const range = resolveRange(start, end, list.length);
    return range === null ? [] : list.slice(range[0], range[1] + 1);
  }

  async lrem(name: string, count: number, value: RedisValue): Promise<number> {
    const list = this.read(name, 'list', 'LREM');
    if (list === undefined) return 0;
    const target = String(value);
    const indexes = list.flatMap((item, index) => (item === target ? [index] : []));
    const doomed = count === 0 ? indexes : count > 0 ? indexes.slice(0, count) : indexes.slice(count);
    for (const index of [...doomed].reverse()) list.splice(index, 1);
    this.dropIfEmpty(name);
    return doomed.length;
  }

  async lset(name: string, index: number, value: RedisValue): Promise<boolean> {
    const list = this.read(name, 'list', 'LSET');
    if (list === undefined) throw replyError('LSET', 'ERR no such key');
    const position = index < 0 ? list.length + index : index;
    if (position < 0 || position >= list.length) throw replyError('LSET', 'ERR index out of range');
    list[position] = String(value);
    return true;
  }

  async sadd(name: string, ...values: RedisValue[]): Promise<number> {
    if (values.length === 0) return 0;
    const set = this.obtain(name, 'set', 'SADD', () => new Set<string>());
    let added = 0;
    for (const value of values) {
      const member = String(value);
      if (!set.has(member)) {
        set.add(member);
        added += 1;
      }
    }
    return added;
  }

  async srem(name: string, ...values: RedisValue[]): Promise<number> {
    const set = this.read(name, 'set', 'SREM');
    if (set === undefined) return 0;
    const removed = values.filter((value) => set.delete(String(value))).length;
    this.dropIfEmpty(name);
    return removed;
  }

  async scard(name: string): Promise<number> {
    return this.read(name, 'set', 'SCARD')?.size ?? 0;
  }

  async sismember(name: string, value: RedisValue): Promise<boolean> {
    return this.read(name, 'set', 'SISMEMBER')?.has(String(value)) ?? false;
  }

  async smembers(name: string): Promise<Set<string>> {
    return new Set(this.read(name, 'set', 'SMEMBERS') ?? []);
  }

  async spop(name: string): Promise<string | null>;
  async spop(name: string, count: number): Promise<string[]>;
  async spop(name: string, count?: number): Promise<string | string[] | null> {
    const set = this.read(name, 'set', 'SPOP');
    const members = set === undefined ? [] : [...set];
    const popped: string[] = [];
    const wanted = Math.min(count ?? 1, members.length);
    for (let taken = 0; taken < wanted; taken += 1) {
      const index = Math.floor(Math.random() * members.length);
      const [member] = members.splice(index, 1) as [string];
      set?.delete(member);
      popped.push(member);
    }
    this.dropIfEmpty(name);
    return count === undefined ? (popped[0] ?? null) : popped;
  }

  async sunion(...keys: string[]): Promise<Set<string>> {
    const union = new Set<string>();
    for (const key of keys) for (const member of this.read(key, 'set', 'SUNION') ?? []) union.add(member);
    return union;
  }

  async sscan(name: string, cursor = '0', options: ScanOptions = {}): Promise<ScanPage> {
    return this.page([...(this.read(name, 'set', 'SSCAN') ?? [])], cursor, options);
  }

  async *sscanIter(name: string, options: ScanOptions = {}): AsyncIterable<string> {
    let cursor = '0';
    do {
      const page = await this.sscan(name, cursor, options);
      yield* page.items;
      cursor = page.cursor;
    } while (cursor !== '0');
  }

  private sorted(name: string, command: string): ScoredMember[] {
    const zset = this.read(name, 'zset', command);
    if (zset === undefined) return [];
    return [...zset].map(([member, score]) => ({ member, score })).sort(compareScored);
  }

  async zadd(name: string, members: Record<string, number>, options: ZAddOptions = {}): Promise<number> {
    const entries = Object.entries(members);
    if (entries.length === 0) return 0;
    const zset = this.obtain(name, 'zset', 'ZADD', () => new Map<string, number>());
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
    this.dropIfEmpty(name);
    return options.ch === true ? changed : added;
  }

  async zincrby(name: string, amount: number, member: string): Promise<number> {
    const zset = this.obtain(name, 'zset', 'ZINCRBY', () => new Map<string, number>());
    const next = (zset.get(member) ?? 0) + amount;
    zset.set(member, next);
    return next;
  }

  async zcard(name: string): Promise<number> {
    return this.read(name, 'zset', 'ZCARD')?.size ?? 0;
  }

  async zcount(name: string, min: ZBound, max: ZBound): Promise<number> {
    const [low, high] = [parseScoreBound(min), parseScoreBound(max)];
    return this.sorted(name, 'ZCOUNT').filter((entry) => inScoreRange(entry.score, low, high)).length;
  }

  async zscore(name: string, member: string): Promise<number | null> {
    return this.read(name, 'zset', 'ZSCORE')?.get(member) ?? null;
  }

  async zrank(name: string, member: string): Promise<number | null> {
    const index = this.sorted(name, 'ZRANK').findIndex((entry) => entry.member === member);
    return index === -1 ? null : index;
  }

  async zrem(name: string, ...members: string[]): Promise<number> {
    const zset = this.read(name, 'zset', 'ZREM');
    if (zset === undefined) return 0;
    const removed = members.filter((member) => zset.delete(member)).length;
    this.dropIfEmpty(name);
    return removed;
  }

  private popEdge(name: string, count: number | undefined, fromTop: boolean): ScoredMember[] {
    const ordered = this.sorted(name, fromTop ? 'ZPOPMAX' : 'ZPOPMIN');
    const picked = (fromTop ? ordered.reverse() : ordered).slice(0, count ?? 1);
    const zset = this.read(name, 'zset', 'ZPOP');
    for (const entry of picked) zset?.delete(entry.member);
    this.dropIfEmpty(name);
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
      const zset = this.read(key, 'zset', command);
      for (const [member, raw] of zset ?? []) {
        const score = raw * weight;
        const current = totals.get(member);
        if (current === undefined) {
          totals.set(member, { score, seen: 1 });
        } else {
          const merged =
            aggregate === 'MIN' ? Math.min(current.score, score) : aggregate === 'MAX' ? Math.max(current.score, score) : current.score + score;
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

  async publish(channel: string, message: string): Promise<number> {
    let delivered = 0;
    for (const listener of [...this.listeners]) {
      if (listener.channels.includes(channel)) {
        this.deliver(listener, message, channel);
        delivered += 1;
      }
      for (const pattern of listener.patterns) {
        if (globMatcher(pattern)(channel)) {
          this.deliver(listener, message, channel, pattern);
          delivered += 1;
        }
      }
    }
    return delivered;
  }

  private deliver(listener: Listener, message: string, channel: string, pattern?: string): void {
    try {
      listener.handler(message, channel, pattern);
    } catch (error) {
      void toCacheError(error);
    }
  }

  async pubsubChannels(pattern = '*'): Promise<string[]> {
    const matches = globMatcher(pattern);
    const active = new Set<string>();
    for (const listener of this.listeners) for (const channel of listener.channels) active.add(channel);
    return [...active].filter(matches);
  }

  private register(listener: Listener): RedisSubscription {
    this.listeners.add(listener);
    return {
      unsubscribe: async () => {
        this.listeners.delete(listener);
      },
    };
  }

  async subscribe(channels: string | string[], handler: PubSubHandler): Promise<RedisSubscription> {
    return this.register({ channels: Array.isArray(channels) ? channels : [channels], patterns: [], handler });
  }

  async psubscribe(patterns: string | string[], handler: PubSubHandler): Promise<RedisSubscription> {
    return this.register({ channels: [], patterns: Array.isArray(patterns) ? patterns : [patterns], handler });
  }
}
