import { replyError } from '../../mocks/mock-store.js';
import type { ConsumerGroup, MockStore, StreamValue } from '../../mocks/mock-store.js';
import { compareIds } from './stream-ids.js';
import type { StreamBatch, StreamEntry, XReadGroupOptions, XReadOptions } from './streams.types.js';

interface Budget {
  count: number;
  size: number;
  taken: number;
}

function budgetOf(options: XReadOptions): Budget {
  return { count: options.maxCount ?? Number.POSITIVE_INFINITY, size: options.maxSize ?? Number.POSITIVE_INFINITY, taken: 0 };
}

function sizeOf(entry: StreamEntry): number {
  const fields = Object.entries(entry.fields ?? {}).reduce((sum, [field, value]) => sum + field.length + value.length, 0);
  return entry.id.length + fields;
}

function admit(budget: Budget, entry: StreamEntry): boolean {
  if (budget.count <= 0 || (budget.taken > 0 && budget.size < sizeOf(entry))) return false;
  budget.count -= 1;
  budget.size -= sizeOf(entry);
  budget.taken += 1;
  return true;
}

export function copyEntry(entry: { id: string; fields: Record<string, string> }): StreamEntry {
  return { id: entry.id, fields: { ...entry.fields } };
}

export function groupOf(stream: StreamValue | undefined, group: string, command: string): ConsumerGroup {
  const found = stream?.groups.get(group);
  if (found === undefined) throw replyError(command, `NOGROUP No such consumer group '${group}'`);
  return found;
}

export class StreamReader {
  constructor(private readonly store: MockStore) {}

  snapshot(streams: Record<string, string>): Record<string, string> {
    return Object.fromEntries(
      Object.entries(streams).map(([name, id]) => [
        name,
        id === '$' ? (this.store.read(name, 'stream', 'XREAD')?.lastId ?? '0-0') : id,
      ]),
    );
  }

  read(streams: Record<string, string>, options: XReadOptions): StreamBatch[] {
    const budget = budgetOf(options);
    return Object.entries(streams).flatMap(([name, after]) => {
      const stream = this.store.read(name, 'stream', 'XREAD');
      const candidates = (stream?.entries ?? []).filter((entry) => compareIds(entry.id, after) > 0);
      const entries = candidates.slice(0, options.count).map(copyEntry).filter((entry) => admit(budget, entry));
      return entries.length === 0 ? [] : [{ stream: name, entries }];
    });
  }

  readGroup(
    group: string,
    consumer: string,
    streams: Record<string, string>,
    options: XReadGroupOptions,
  ): StreamBatch[] {
    const budget = budgetOf(options);
    return Object.entries(streams).flatMap(([name, after]) => {
      const stream = this.store.read(name, 'stream', 'XREADGROUP');
      const found = groupOf(stream, group, 'XREADGROUP');
      const history = after !== '>';
      const entries = history
        ? this.history(stream as StreamValue, found, consumer, after, options, budget)
        : this.fresh(stream as StreamValue, found, consumer, options, budget);
      return entries.length === 0 && !history ? [] : [{ stream: name, entries }];
    });
  }

  private history(
    stream: StreamValue,
    group: ConsumerGroup,
    consumer: string,
    after: string,
    options: XReadGroupOptions,
    budget: Budget,
  ): StreamEntry[] {
    const owned = [...group.pending]
      .filter(([id, pending]) => pending.consumer === consumer && compareIds(id, after) > 0)
      .sort(([left], [right]) => compareIds(left, right))
      .slice(0, options.count);
    const result: StreamEntry[] = [];
    for (const [id, pending] of owned) {
      const stored = stream.entries.find((entry) => entry.id === id);
      const entry = stored === undefined ? { id, fields: null } : copyEntry(stored);
      if (!admit(budget, entry)) break;
      pending.deliveredAt = this.store.now();
      pending.deliveries += 1;
      result.push(entry);
    }
    return result;
  }

  private fresh(
    stream: StreamValue,
    group: ConsumerGroup,
    consumer: string,
    options: XReadGroupOptions,
    budget: Budget,
  ): StreamEntry[] {
    const claimed = options.claimMinIdleTime === undefined ? [] : this.reclaim(stream, group, consumer, options.claimMinIdleTime, budget);
    const limit = options.count === undefined ? undefined : Math.max(options.count - claimed.length, 0);
    const result: StreamEntry[] = [...claimed];
    for (const stored of stream.entries.filter((entry) => compareIds(entry.id, group.lastDelivered) > 0).slice(0, limit)) {
      const entry = copyEntry(stored);
      if (!admit(budget, entry)) break;
      group.lastDelivered = entry.id;
      if (options.noAck !== true) group.pending.set(entry.id, { consumer, deliveredAt: this.store.now(), deliveries: 1 });
      result.push(entry);
    }
    return result;
  }

  private reclaim(
    stream: StreamValue,
    group: ConsumerGroup,
    consumer: string,
    minIdleTime: number,
    budget: Budget,
  ): StreamEntry[] {
    const now = this.store.now();
    const idle = [...group.pending]
      .filter(([, pending]) => now - pending.deliveredAt >= minIdleTime)
      .sort(([, left], [, right]) => left.deliveredAt - right.deliveredAt);
    const result: StreamEntry[] = [];
    for (const [id, pending] of idle) {
      const stored = stream.entries.find((entry) => entry.id === id);
      if (stored === undefined) continue;
      const entry = { ...copyEntry(stored), idleMs: now - pending.deliveredAt, deliveryCount: pending.deliveries };
      if (!admit(budget, entry)) break;
      pending.consumer = consumer;
      pending.deliveredAt = now;
      pending.deliveries += 1;
      result.push(entry);
    }
    return result;
  }
}
