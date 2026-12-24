import { CacheError, CacheWrongTypeError } from '@archinest/core';
import { globMatcher } from '../internal/glob.js';
import type { RedisValue, ScanOptions, ScanPage } from '../ports/redis.types.js';
import type { PubSubHandler } from '../resources/pubsub/pubsub.types.js';

export interface PendingEntry {
  consumer: string;
  deliveredAt: number;
  deliveries: number;
}

export interface ConsumerGroup {
  lastDelivered: string;
  pending: Map<string, PendingEntry>;
}

export interface StreamValue {
  entries: { id: string; fields: Record<string, string> }[];
  lastId: string;
  groups: Map<string, ConsumerGroup>;
}

export interface SketchValue {
  width: number;
  depth: number;
}

export interface ArrayValue {
  items: Map<number, string>;
  cursor: number;
}

interface Values {
  array: ArrayValue;
  string: string;
  hash: Map<string, string>;
  list: string[];
  set: Set<string>;
  zset: Map<string, number>;
  stream: StreamValue;
  cms: SketchValue;
}

type Stored = { [K in keyof Values]: { kind: K; value: Values[K] } }[keyof Values];

export interface Slot {
  data: Stored;
  expiresAt: number | null;
  noEvict?: boolean;
}

export interface Listener {
  patterns: string[];
  channels: string[];
  shardChannels?: string[];
  handler: PubSubHandler;
}

export const INTEGER = /^-?\d+$/;

export function wrongType(command: string): CacheWrongTypeError {
  return new CacheWrongTypeError({
    command,
    error: 'WRONGTYPE Operation against a key holding the wrong kind of value',
  });
}

export function replyError(command: string, message: string): CacheError {
  return new CacheError({ command, error: message });
}

export function resolveRange(start: number, end: number, length: number): [number, number] | null {
  let from = start < 0 ? length + start : start;
  let to = end < 0 ? length + end : end;
  if (from < 0) from = 0;
  if (to >= length) to = length - 1;
  return from > to || from >= length ? null : [from, to];
}

export function formatFloat(value: number): string {
  return String(Number.parseFloat(value.toPrecision(15)));
}

export class MockStore {
  readonly keyspace = new Map<string, Slot>();
  readonly settings = new Map<string, string>();
  readonly listeners = new Set<Listener>();
  readonly waiters = new Set<() => void>();
  private readonly memberDeadlines = new WeakMap<Set<string>, Map<string, number>>();
  private readonly slotIds = new WeakMap<Slot, number>();
  private lastSlotId = 0;
  private readonly binary = new WeakMap<object, Map<string, Buffer>>();
  private offsetMs = 0;

  constructor(private readonly clock: () => number) {}

  now(): number {
    return this.clock() + this.offsetMs;
  }

  advanceTime(milliseconds: number): void {
    this.offsetMs += milliseconds;
  }

  get size(): number {
    this.sweep();
    return this.keyspace.size;
  }

  sweep(): void {
    for (const key of [...this.keyspace.keys()]) this.slotOf(key);
  }

  stateOf(key: string): string {
    const slot = this.slotOf(key);
    if (slot === undefined) return '';
    const deadlines = slot.data.kind === 'set' ? this.memberDeadlines.get(slot.data.value) : undefined;
    return JSON.stringify([this.idOf(slot), slot.expiresAt, slot.data.value, deadlines], (_, value: unknown) =>
      value instanceof Map || value instanceof Set ? [...value] : value,
    );
  }

  private idOf(slot: Slot): number {
    const id = this.slotIds.get(slot) ?? (this.lastSlotId += 1);
    this.slotIds.set(slot, id);
    return id;
  }

  keepBytes(container: object, field: string, value: RedisValue): string {
    const text = String(value);
    if (!Buffer.isBuffer(value)) return text;
    const fields = this.binary.get(container) ?? new Map<string, Buffer>();
    this.binary.set(container, fields.set(field, value));
    return text;
  }

  bytesOf(container: object, field: string, text: string): Buffer {
    const kept = this.binary.get(container)?.get(field);
    return kept !== undefined && kept.toString() === text ? kept : Buffer.from(text);
  }

  stringBytes(key: string, command: string): Buffer | undefined {
    const text = this.read(key, 'string', command);
    const slot = this.keyspace.get(key);
    return text === undefined || slot === undefined ? undefined : this.bytesOf(slot, '', text);
  }

  writeValue(key: string, value: RedisValue, expiresAt: number | null): void {
    this.writeString(key, String(value), expiresAt);
    this.keepBytes(this.keyspace.get(key) as Slot, '', value);
  }

  deadlinesOf(members: Set<string>): Map<string, number> {
    const existing = this.memberDeadlines.get(members);
    if (existing !== undefined) return existing;
    const created = new Map<string, number>();
    this.memberDeadlines.set(members, created);
    return created;
  }

  private purgeMembers(members: Set<string>): void {
    const deadlines = this.memberDeadlines.get(members);
    if (deadlines === undefined) return;
    const now = this.now();
    for (const [member, deadline] of deadlines) {
      if (deadline > now) continue;
      members.delete(member);
      deadlines.delete(member);
    }
  }

  wake(): void {
    for (const waiter of [...this.waiters]) waiter();
  }

  waitFor<T>(attempt: () => T | undefined, timeoutMs: number): Promise<T | undefined> {
    const immediate = attempt();
    if (immediate !== undefined) return Promise.resolve(immediate);
    return new Promise((resolve, reject) => {
      let timer: NodeJS.Timeout | undefined;
      const finish = (): void => {
        clearTimeout(timer);
        this.waiters.delete(waiter);
      };
      const waiter = (): void => {
        try {
          const found = attempt();
          if (found === undefined) return;
          finish();
          resolve(found);
        } catch (error) {
          finish();
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      };
      this.waiters.add(waiter);
      if (timeoutMs <= 0) return;
      timer = setTimeout(() => {
        finish();
        resolve(undefined);
      }, timeoutMs);
    });
  }

  slotOf(key: string): Slot | undefined {
    const slot = this.keyspace.get(key);
    if (slot === undefined) return undefined;
    if (slot.expiresAt !== null && slot.expiresAt <= this.now()) {
      this.keyspace.delete(key);
      return undefined;
    }
    if (slot.data.kind !== 'set') return slot;
    this.purgeMembers(slot.data.value);
    if (slot.data.value.size > 0) return slot;
    this.keyspace.delete(key);
    return undefined;
  }

  read<K extends keyof Values>(key: string, kind: K, command: string): Values[K] | undefined {
    const slot = this.slotOf(key);
    if (slot === undefined) return undefined;
    if (slot.data.kind !== kind) throw wrongType(command);
    return slot.data.value as Values[K];
  }

  obtain<K extends keyof Values>(key: string, kind: K, command: string, create: () => Values[K]): Values[K] {
    const existing = this.read(key, kind, command);
    if (existing !== undefined) return existing;
    const value = create();
    this.keyspace.set(key, { data: { kind, value } as Stored, expiresAt: null });
    return value;
  }

  writeString(key: string, value: string, expiresAt: number | null): void {
    const noEvict = this.keyspace.get(key)?.noEvict;
    this.keyspace.set(key, { data: { kind: 'string', value }, expiresAt, noEvict });
  }

  writeKeepTtl(key: string, text: string): void {
    this.writeString(key, text, this.slotOf(key)?.expiresAt ?? null);
  }

  dropIfEmpty(key: string): void {
    const slot = this.keyspace.get(key);
    if (slot === undefined) return;
    const { data } = slot;
    const empty =
      (data.kind === 'list' && data.value.length === 0) ||
      (data.kind === 'array' && data.value.items.size === 0) ||
      ((data.kind === 'set' || data.kind === 'hash' || data.kind === 'zset') && data.value.size === 0);
    if (empty) this.keyspace.delete(key);
  }

  page(items: string[], cursor: string, options: ScanOptions): ScanPage {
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
}
