import { globMatcher } from '../../internal/glob.js';
import type { Mixin } from '../../internal/mixin.js';
import type { MockHost } from '../../mocks/mock-base.js';
import { replyError } from '../../mocks/mock-store.js';
import type { Slot } from '../../mocks/mock-store.js';
import type { ScanOptions, ScanPage } from '../../ports/redis.types.js';
import type { KeysPort } from './keys.port.js';
import type { BlessFlag, TypeName } from './keys.types.js';

export function KeysMockMixin<TBase extends MockHost>(Base: TBase): Mixin<TBase, KeysPort> {
  class KeysMockCommands extends Base implements KeysPort {
    async exists(...keys: string[]): Promise<number> {
      return keys.filter((key) => this.store.slotOf(key) !== undefined).length;
    }

    async delete(...keys: string[]): Promise<number> {
      let removed = 0;
      for (const key of keys) {
        if (this.store.slotOf(key) !== undefined) {
          this.store.keyspace.delete(key);
          removed += 1;
        }
      }
      return removed;
    }

    async unlink(...keys: string[]): Promise<number> {
      return this.delete(...keys);
    }

    async keys(pattern = '*'): Promise<string[]> {
      this.store.sweep();
      const matches = globMatcher(pattern);
      return [...this.store.keyspace.keys()].filter(matches);
    }

    async type(key: string): Promise<TypeName> {
      const kind = this.store.slotOf(key)?.data.kind ?? 'none';
      return kind === 'cms' ? 'CMSk-TYPE' : kind;
    }

    async ttl(key: string): Promise<number> {
      const remaining = await this.pttl(key);
      return remaining < 0 ? remaining : Math.round(remaining / 1000);
    }

    async pttl(key: string): Promise<number> {
      const slot = this.store.slotOf(key);
      if (slot === undefined) return -2;
      return slot.expiresAt === null ? -1 : slot.expiresAt - this.store.now();
    }

    async expire(key: string, seconds: number): Promise<boolean> {
      return this.pexpire(key, seconds * 1000);
    }

    async pexpire(key: string, milliseconds: number): Promise<boolean> {
      const slot = this.store.slotOf(key);
      if (slot === undefined) return false;
      if (milliseconds <= 0) {
        this.store.keyspace.delete(key);
        return true;
      }
      slot.expiresAt = this.store.now() + milliseconds;
      return true;
    }

    async persist(key: string): Promise<boolean> {
      const slot = this.store.slotOf(key);
      if (slot === undefined || slot.expiresAt === null) return false;
      slot.expiresAt = null;
      return true;
    }

    async scan(cursor = '0', options: ScanOptions = {}): Promise<ScanPage> {
      this.store.sweep();
      const typed = options.type;
      const keys = [...this.store.keyspace.entries()]
        .filter(([, slot]) => typed === undefined || slot.data.kind === typed)
        .map(([key]) => key);
      return this.store.page(keys, cursor, options);
    }

    async *scanIter(options: ScanOptions = {}): AsyncIterable<string> {
      let cursor = '0';
      do {
        const page = await this.scan(cursor, options);
        yield* page.items;
        cursor = page.cursor;
      } while (cursor !== '0');
    }

    async deleteIfEquals(key: string, value: string): Promise<boolean> {
      const slot = this.store.slotOf(key);
      if (slot?.data.kind !== 'string' || slot.data.value !== value) return false;
      this.store.keyspace.delete(key);
      return true;
    }

    async pexpireIfEquals(key: string, value: string, milliseconds: number): Promise<boolean> {
      const slot = this.store.slotOf(key);
      if (slot?.data.kind !== 'string' || slot.data.value !== value) return false;
      return this.pexpire(key, milliseconds);
    }

    private existing(key: string): Slot {
      const slot = this.store.slotOf(key);
      if (slot === undefined) throw replyError('BLESS', 'ERR no such key');
      return slot;
    }

    async blessGet(key: string): Promise<string[]> {
      return this.existing(key).noEvict === true ? ['NO-EVICT'] : [];
    }

    async blessSet(key: string, _flag: BlessFlag): Promise<number> {
      const slot = this.existing(key);
      if (slot.noEvict === true) return 0;
      slot.noEvict = true;
      return 1;
    }

    async blessClear(key: string, _flag: BlessFlag): Promise<number> {
      const slot = this.existing(key);
      if (slot.noEvict !== true) return 0;
      slot.noEvict = false;
      return 1;
    }

    async blessScan(cursor: string, _flag: BlessFlag, options: { count?: number } = {}): Promise<ScanPage> {
      this.store.sweep();
      const blessed = [...this.store.keyspace].filter(([, slot]) => slot.noEvict === true).map(([key]) => key);
      return this.store.page(blessed, cursor, options);
    }
  }
  return KeysMockCommands;
}
