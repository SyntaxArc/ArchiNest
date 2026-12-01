import type { MockStore } from '../../mocks/mock-store.js';
import type { RedisValue, ScanOptions, ScanPage } from '../../ports/redis.types.js';
import { SetsPort } from './sets.port.js';

export class SetsMock extends SetsPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async sadd(name: string, ...values: RedisValue[]): Promise<number> {
    if (values.length === 0) return 0;
    const set = this.store.obtain(name, 'set', 'SADD', () => new Set<string>());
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
    const set = this.store.read(name, 'set', 'SREM');
    if (set === undefined) return 0;
    const removed = values.filter((value) => set.delete(String(value))).length;
    this.store.dropIfEmpty(name);
    return removed;
  }

  async scard(name: string): Promise<number> {
    return this.store.read(name, 'set', 'SCARD')?.size ?? 0;
  }

  async sismember(name: string, value: RedisValue): Promise<boolean> {
    return this.store.read(name, 'set', 'SISMEMBER')?.has(String(value)) ?? false;
  }

  async smembers(name: string): Promise<Set<string>> {
    return new Set(this.store.read(name, 'set', 'SMEMBERS') ?? []);
  }

  async spop(name: string): Promise<string | null>;
  async spop(name: string, count: number): Promise<string[]>;
  async spop(name: string, count?: number): Promise<string | string[] | null> {
    const set = this.store.read(name, 'set', 'SPOP');
    const members = set === undefined ? [] : [...set];
    const popped: string[] = [];
    const wanted = Math.min(count ?? 1, members.length);
    for (let taken = 0; taken < wanted; taken += 1) {
      const index = Math.floor(Math.random() * members.length);
      const [member] = members.splice(index, 1) as [string];
      set?.delete(member);
      popped.push(member);
    }
    this.store.dropIfEmpty(name);
    return count === undefined ? (popped[0] ?? null) : popped;
  }

  async sunion(...keys: string[]): Promise<Set<string>> {
    const union = new Set<string>();
    for (const key of keys) for (const member of this.store.read(key, 'set', 'SUNION') ?? []) union.add(member);
    return union;
  }

  async sscan(name: string, cursor = '0', options: ScanOptions = {}): Promise<ScanPage> {
    return this.store.page([...(this.store.read(name, 'set', 'SSCAN') ?? [])], cursor, options);
  }

  async *sscanIter(name: string, options: ScanOptions = {}): AsyncIterable<string> {
    let cursor = '0';
    do {
      const page = await this.sscan(name, cursor, options);
      yield* page.items;
      cursor = page.cursor;
    } while (cursor !== '0');
  }
}
