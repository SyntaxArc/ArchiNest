import { globMatcher } from '../../internal/glob.js';
import type { Mixin } from '../../internal/mixin.js';
import type { MockHost } from '../../mocks/mock-base.js';
import { INTEGER, replyError } from '../../mocks/mock-store.js';
import type { RedisValue, ScanOptions } from '../../ports/redis.types.js';
import type { HashesPort } from './hashes.port.js';

export function HashesMockMixin<TBase extends MockHost>(Base: TBase): Mixin<TBase, HashesPort> {
  class HashesMockCommands extends Base implements HashesPort {
    async hset(name: string, field: string, value: RedisValue): Promise<number>;
    async hset(name: string, mapping: Record<string, RedisValue>): Promise<number>;
    async hset(name: string, fieldOrMapping: string | Record<string, RedisValue>, value?: RedisValue): Promise<number> {
      const hash = this.store.obtain(name, 'hash', 'HSET', () => new Map<string, string>());
      const entries =
        typeof fieldOrMapping === 'string'
          ? [[fieldOrMapping, value as RedisValue] as const]
          : Object.entries(fieldOrMapping);
      let created = 0;
      for (const [field, fieldValue] of entries) {
        if (!hash.has(field)) created += 1;
        hash.set(field, this.store.keepBytes(hash, field, fieldValue));
      }
      this.store.dropIfEmpty(name);
      return created;
    }

    async hget(name: string, field: string): Promise<string | null> {
      return this.store.read(name, 'hash', 'HGET')?.get(field) ?? null;
    }

    async hgetBuffer(name: string, field: string): Promise<Buffer | null> {
      const hash = this.store.read(name, 'hash', 'HGET');
      const text = hash?.get(field);
      return hash === undefined || text === undefined ? null : this.store.bytesOf(hash, field, text);
    }

    async hmget(name: string, ...fields: string[]): Promise<(string | null)[]> {
      const hash = this.store.read(name, 'hash', 'HMGET');
      return fields.map((field) => hash?.get(field) ?? null);
    }

    async hgetall(name: string): Promise<Record<string, string>> {
      return Object.fromEntries(this.store.read(name, 'hash', 'HGETALL') ?? []);
    }

    async hdel(name: string, ...fields: string[]): Promise<number> {
      const hash = this.store.read(name, 'hash', 'HDEL');
      if (hash === undefined) return 0;
      const removed = fields.filter((field) => hash.delete(field)).length;
      this.store.dropIfEmpty(name);
      return removed;
    }

    async hexists(name: string, field: string): Promise<boolean> {
      return this.store.read(name, 'hash', 'HEXISTS')?.has(field) ?? false;
    }

    async hkeys(name: string): Promise<string[]> {
      return [...(this.store.read(name, 'hash', 'HKEYS')?.keys() ?? [])];
    }

    async hvals(name: string): Promise<string[]> {
      return [...(this.store.read(name, 'hash', 'HVALS')?.values() ?? [])];
    }

    async hlen(name: string): Promise<number> {
      return this.store.read(name, 'hash', 'HLEN')?.size ?? 0;
    }

    async hincrBy(name: string, field: string, amount = 1): Promise<number> {
      const hash = this.store.obtain(name, 'hash', 'HINCRBY', () => new Map<string, string>());
      const current = hash.get(field) ?? '0';
      if (!INTEGER.test(current)) throw replyError('HINCRBY', 'ERR hash value is not an integer');
      const next = Number(current) + amount;
      hash.set(field, String(next));
      return next;
    }

    async *hscanIter(name: string, options: ScanOptions = {}): AsyncIterable<[string, string]> {
      const matches = globMatcher(options.match ?? '*');
      const entries = [...(this.store.read(name, 'hash', 'HSCAN') ?? [])];
      yield* entries.filter(([field]) => matches(field));
    }
  }
  return HashesMockCommands;
}
