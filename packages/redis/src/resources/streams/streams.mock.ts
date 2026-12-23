import { replyError } from '../../mocks/mock-store.js';
import type { MockStore, StreamValue } from '../../mocks/mock-store.js';
import type { RedisValue } from '../../ports/redis.types.js';
import { compareIds, nextId, rangeBound } from './stream-ids.js';
import { StreamReader, copyEntry, groupOf } from './stream-reads.mock.js';
import { StreamsPort } from './streams.port.js';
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

function emptyStream(): StreamValue {
  return { entries: [], lastId: '0-0', groups: new Map() };
}

function within(id: string, start: string, end: string): boolean {
  const low = rangeBound(start, false);
  const high = rangeBound(end, true);
  const fromLow = compareIds(id, low.id);
  const toHigh = compareIds(id, high.id);
  return (low.exclusive ? fromLow > 0 : fromLow >= 0) && (high.exclusive ? toHigh < 0 : toHigh <= 0);
}

export class StreamsMock extends StreamsPort {
  private readonly reader: StreamReader;

  constructor(private readonly store: MockStore) {
    super();
    this.reader = new StreamReader(store);
  }

  private stream(name: string, command: string): StreamValue | undefined {
    return this.store.read(name, 'stream', command);
  }

  async xadd(name: string, fields: Record<string, RedisValue>, options: XAddOptions = {}): Promise<string> {
    const existing = this.stream(name, 'XADD');
    const id = nextId(existing?.lastId ?? '0-0', options.id ?? '*', this.store.now());
    const stream = this.store.obtain(name, 'stream', 'XADD', emptyStream);
    stream.entries.push({
      id,
      fields: Object.fromEntries(Object.entries(fields).map(([field, value]) => [field, String(value)])),
    });
    stream.lastId = id;
    if (options.maxLen !== undefined) await this.xtrim(name, options.maxLen);
    for (const wake of [...this.store.streamWaiters]) wake();
    return id;
  }

  async xlen(name: string): Promise<number> {
    return this.stream(name, 'XLEN')?.entries.length ?? 0;
  }

  async xrange(name: string, start = '-', end = '+', count?: number): Promise<StreamEntry[]> {
    const entries = this.stream(name, 'XRANGE')?.entries ?? [];
    return entries.filter((entry) => within(entry.id, start, end)).slice(0, count).map(copyEntry);
  }

  async xrevrange(name: string, end = '+', start = '-', count?: number): Promise<StreamEntry[]> {
    return (await this.xrange(name, start, end)).reverse().slice(0, count);
  }

  async xtrim(name: string, maxLen: number): Promise<number> {
    const stream = this.stream(name, 'XTRIM');
    if (stream === undefined) return 0;
    return stream.entries.splice(0, Math.max(stream.entries.length - maxLen, 0)).length;
  }

  async xdel(name: string, ...ids: string[]): Promise<number> {
    const stream = this.stream(name, 'XDEL');
    if (stream === undefined) return 0;
    const before = stream.entries.length;
    stream.entries = stream.entries.filter((entry) => !ids.includes(entry.id));
    return before - stream.entries.length;
  }

  async xread(streams: Record<string, string>, options: XReadOptions = {}): Promise<StreamBatch[]> {
    const from = this.reader.snapshot(streams);
    return this.waitFor(() => this.reader.read(from, options), options.block);
  }

  async xreadgroup(
    group: string,
    consumer: string,
    streams: Record<string, string>,
    options: XReadGroupOptions = {},
  ): Promise<StreamBatch[]> {
    return this.waitFor(() => this.reader.readGroup(group, consumer, streams, options), options.block);
  }

  private async waitFor(read: () => StreamBatch[], block: number | undefined): Promise<StreamBatch[]> {
    const immediate = read();
    if (immediate.length > 0 || block === undefined) return immediate;
    return new Promise((resolve, reject) => {
      let timer: NodeJS.Timeout | undefined;
      const finish = (): void => {
        if (timer !== undefined) clearTimeout(timer);
        this.store.streamWaiters.delete(wake);
      };
      const wake = (): void => {
        try {
          const batches = read();
          if (batches.length === 0) return;
          finish();
          resolve(batches);
        } catch (error) {
          finish();
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      };
      this.store.streamWaiters.add(wake);
      if (block > 0) {
        timer = setTimeout(() => {
          finish();
          resolve([]);
        }, block);
      }
    });
  }

  async xgroupCreate(name: string, group: string, id = '$', options: XGroupCreateOptions = {}): Promise<boolean> {
    if (this.stream(name, 'XGROUP') === undefined && options.mkStream !== true) {
      throw replyError('XGROUP', 'ERR The XGROUP subcommand requires the key to exist');
    }
    const stream = this.store.obtain(name, 'stream', 'XGROUP', emptyStream);
    if (stream.groups.has(group)) throw replyError('XGROUP', 'BUSYGROUP Consumer Group name already exists');
    const lastDelivered = id === '$' ? stream.lastId : rangeBound(id, false).id;
    stream.groups.set(group, { lastDelivered, pending: new Map() });
    return true;
  }

  async xgroupDestroy(name: string, group: string): Promise<boolean> {
    return this.stream(name, 'XGROUP')?.groups.delete(group) ?? false;
  }

  async xack(name: string, group: string, ...ids: string[]): Promise<number> {
    const found = this.stream(name, 'XACK')?.groups.get(group);
    if (found === undefined) return 0;
    return ids.filter((id) => found.pending.delete(id)).length;
  }

  async xpending(name: string, group: string): Promise<XPendingSummary> {
    const found = groupOf(this.stream(name, 'XPENDING'), group, 'XPENDING');
    const ids = [...found.pending.keys()].sort(compareIds);
    const consumers: Record<string, number> = {};
    for (const { consumer } of found.pending.values()) consumers[consumer] = (consumers[consumer] ?? 0) + 1;
    return { count: ids.length, minId: ids[0] ?? null, maxId: ids.at(-1) ?? null, consumers };
  }

  async xpendingRange(name: string, group: string, options: XPendingRangeOptions = {}): Promise<XPendingEntry[]> {
    const found = groupOf(this.stream(name, 'XPENDING'), group, 'XPENDING');
    const now = this.store.now();
    return [...found.pending]
      .filter(
        ([id, pending]) =>
          within(id, options.start ?? '-', options.end ?? '+') &&
          now - pending.deliveredAt >= (options.minIdleTime ?? 0) &&
          (options.consumer === undefined || pending.consumer === options.consumer),
      )
      .sort(([left], [right]) => compareIds(left, right))
      .slice(0, options.count ?? 10)
      .map(([id, pending]) => ({
        id,
        consumer: pending.consumer,
        idleMs: now - pending.deliveredAt,
        deliveryCount: pending.deliveries,
      }));
  }

  async xclaim(name: string, group: string, consumer: string, minIdleTime: number, ids: string[]): Promise<StreamEntry[]> {
    const stream = this.stream(name, 'XCLAIM');
    const found = groupOf(stream, group, 'XCLAIM');
    const now = this.store.now();
    return ids.flatMap((id) => {
      const pending = found.pending.get(id);
      if (pending === undefined || now - pending.deliveredAt < minIdleTime) return [];
      const entry = stream?.entries.find((candidate) => candidate.id === id);
      if (entry === undefined) {
        found.pending.delete(id);
        return [];
      }
      found.pending.set(id, { consumer, deliveredAt: now, deliveries: pending.deliveries + 1 });
      return [copyEntry(entry)];
    });
  }

  async xautoclaim(
    name: string,
    group: string,
    consumer: string,
    minIdleTime: number,
    start = '0-0',
    count = 100,
  ): Promise<XAutoClaimResult> {
    const found = groupOf(this.stream(name, 'XAUTOCLAIM'), group, 'XAUTOCLAIM');
    const ids = [...found.pending.keys()].filter((id) => within(id, start, '+')).sort(compareIds);
    const entries = await this.xclaim(name, group, consumer, minIdleTime, ids.slice(0, count));
    return { cursor: ids[count] ?? '0-0', entries };
  }
}
