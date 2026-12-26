import { wire } from '../../internal/arguments.js';
import { validateIncrEx } from '../../internal/increx.js';
import type { Mixin } from '../../internal/mixin.js';
import type { MockHost } from '../../mocks/mock-base.js';
import { INTEGER, formatFloat, replyError, wrongType } from '../../mocks/mock-store.js';
import type { RedisValue } from '../../ports/redis.types.js';
import type { StringsPort } from './strings.port.js';
import type { BitRangeOptions, IncrExOptions, IncrExResult, SetOptions } from './strings.types.js';

export function StringsMockMixin<TBase extends MockHost>(Base: TBase): Mixin<TBase, StringsPort> {
  class StringsMockCommands extends Base implements StringsPort {
    async get(key: string): Promise<string | null> {
      return this.store.read(key, 'string', 'GET') ?? null;
    }

    async getBuffer(key: string): Promise<Buffer | null> {
      return this.store.stringBytes(key, 'GET') ?? null;
    }

    async set(key: string, value: RedisValue, options: SetOptions & { get: true }): Promise<string | null>;
    async set(key: string, value: RedisValue, options?: SetOptions): Promise<boolean>;
    async set(key: string, value: RedisValue, options: SetOptions = {}): Promise<boolean | string | null> {
      const previous = options.get === true ? (this.store.read(key, 'string', 'SET') ?? null) : null;
      const isWritten = this.write(key, value, options);
      return options.get === true ? previous : isWritten;
    }

    private write(key: string, value: RedisValue, options: SetOptions): boolean {
      const existing = this.store.slotOf(key);
      if (options.nx === true && existing !== undefined) return false;
      if (options.xx === true && existing === undefined) return false;
      let expiresAt: number | null = null;
      if (options.keepTtl === true && existing !== undefined) expiresAt = existing.expiresAt;
      if (options.ex !== undefined) expiresAt = this.store.now() + options.ex * 1000;
      if (options.px !== undefined) expiresAt = this.store.now() + options.px;
      if (options.exat !== undefined) expiresAt = options.exat * 1000;
      if (options.pxat !== undefined) expiresAt = options.pxat;
      for (const amount of [options.ex, options.px]) {
        if (amount !== undefined && amount <= 0) throw replyError('SET', 'ERR invalid expire time in set');
      }
      this.store.writeValue(key, value, expiresAt);
      return true;
    }

    async getSet(key: string, value: RedisValue): Promise<string | null> {
      const previous = this.store.read(key, 'string', 'SET') ?? null;
      await this.set(key, value);
      return previous;
    }

    async getDel(key: string): Promise<string | null> {
      const previous = this.store.read(key, 'string', 'GETDEL') ?? null;
      this.store.keyspace.delete(key);
      return previous;
    }

    async mget(...keys: string[]): Promise<(string | null)[]> {
      return keys.map((key) => {
        const slot = this.store.slotOf(key);
        return slot?.data.kind === 'string' ? slot.data.value : null;
      });
    }

    async mset(mapping: Record<string, RedisValue>): Promise<boolean> {
      for (const [key, value] of Object.entries(mapping)) await this.set(key, value);
      return true;
    }

    async append(key: string, value: RedisValue): Promise<number> {
      const current = this.store.stringBytes(key, 'APPEND') ?? Buffer.alloc(0);
      const next = Buffer.concat([current, Buffer.from(wire(value))]);
      this.store.writeValue(key, next, this.store.slotOf(key)?.expiresAt ?? null);
      return next.length;
    }

    private integerOf(key: string, command: string): number {
      const current = this.store.read(key, 'string', command);
      if (current === undefined) return 0;
      if (!INTEGER.test(current)) throw replyError(command, 'ERR value is not an integer or out of range');
      return Number(current);
    }

    async incrBy(key: string, amount = 1): Promise<number> {
      const next = this.integerOf(key, 'INCRBY') + amount;
      this.store.writeKeepTtl(key, String(next));
      return next;
    }

    async decrBy(key: string, amount = 1): Promise<number> {
      return this.incrBy(key, -amount);
    }

    async incrByFloat(key: string, amount: number): Promise<number> {
      const current = this.store.read(key, 'string', 'INCRBYFLOAT');
      const base = current === undefined ? 0 : Number(current);
      if (Number.isNaN(base)) throw replyError('INCRBYFLOAT', 'ERR value is not a valid float');
      const text = formatFloat(base + amount);
      this.store.writeKeepTtl(key, text);
      return Number(text);
    }

    async increx(key: string, options: IncrExOptions = {}): Promise<IncrExResult> {
      validateIncrEx(options);
      const slot = this.store.slotOf(key);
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
      this.store.writeKeepTtl(key, formatFloat(value));
      const stored = this.store.keyspace.get(key);
      if (stored === undefined) return [value, applied];
      if (options.persist === true) {
        stored.expiresAt = null;
      } else {
        const expiry = this.expiryOf(options);
        if (expiry !== null && (options.enx !== true || stored.expiresAt === null)) stored.expiresAt = expiry;
      }
      return [value, applied];
    }

    private expiryOf(options: IncrExOptions): number | null {
      if (options.ex !== undefined) return this.store.now() + options.ex * 1000;
      if (options.px !== undefined) return this.store.now() + options.px;
      if (options.exat !== undefined) return options.exat * 1000;
      if (options.pxat !== undefined) return options.pxat;
      return null;
    }

    async bitRangeIntArray(key: string, start: number, end: number, options: BitRangeOptions = {}): Promise<number[]> {
      const limit = options.limit;
      if (limit !== undefined && limit < 0) throw replyError('BITRANGEINTARRAY', "ERR LIMIT can't be negative");
      const bytes = this.store.stringBytes(key, 'BITRANGEINTARRAY') ?? Buffer.alloc(0);
      const width = options.unit === 'BIT' ? 1 : 8;
      const length = (bytes.length * 8) / width;
      const from = Math.max(start < 0 ? length + start : start, 0);
      const to = Math.min(end < 0 ? length + end : end, length - 1);
      const wanted = options.zeros === true ? 0 : 1;
      const offsets: number[] = [];
      for (let offset = from * width; offset < (to + 1) * width; offset += 1) {
        const bit = ((bytes[offset >> 3] as number) >> (7 - (offset % 8))) & 1;
        if (bit !== wanted) continue;
        const last = offsets.at(-1);
        const isFull = limit !== undefined && offsets.length >= limit;
        if (isFull && (width === 1 || last === undefined || last >> 3 !== offset >> 3)) break;
        offsets.push(offset);
      }
      return offsets;
    }
  }
  return StringsMockCommands;
}
