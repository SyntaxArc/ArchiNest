import { CacheError, CacheWrongTypeError } from '@archinest/core';
import { globMatcher } from '../internal/glob.js';
import type { ScanOptions, ScanPage } from '../ports/redis.types.js';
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
}

type Stored = { [K in keyof Values]: { kind: K; value: Values[K] } }[keyof Values];

export interface Slot {
  data: Stored;
  expiresAt: number | null;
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
  readonly streamWaiters = new Set<() => void>();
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
    const now = this.now();
    for (const [key, slot] of this.keyspace) {
      if (slot.expiresAt !== null && slot.expiresAt <= now) this.keyspace.delete(key);
    }
  }

  slotOf(key: string): Slot | undefined {
    const slot = this.keyspace.get(key);
    if (slot === undefined) return undefined;
    if (slot.expiresAt !== null && slot.expiresAt <= this.now()) {
      this.keyspace.delete(key);
      return undefined;
    }
    return slot;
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
    this.keyspace.set(key, { data: { kind: 'string', value }, expiresAt });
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
