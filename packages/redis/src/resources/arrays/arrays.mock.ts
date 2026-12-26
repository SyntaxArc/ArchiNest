import type { Mixin } from '../../internal/mixin.js';
import type { MockHost } from '../../mocks/mock-base.js';
import { replyError } from '../../mocks/mock-store.js';
import type { ArrayValue } from '../../mocks/mock-store.js';
import type { RedisValue } from '../../ports/redis.types.js';
import type { ArraysPort } from './arrays.port.js';

function position(index: number, command: string): number {
  if (!Number.isSafeInteger(index) || index < 0) throw replyError(command, 'ERR invalid array index');
  return index;
}

export function ArraysMockMixin<TBase extends MockHost>(Base: TBase): Mixin<TBase, ArraysPort> {
  class ArraysMockCommands extends Base implements ArraysPort {
    private array(name: string, command: string): ArrayValue {
      return this.store.obtain(name, 'array', command, () => ({ items: new Map<number, string>(), cursor: 0 }));
    }

    async arset(name: string, index: number, ...values: RedisValue[]): Promise<number> {
      const start = position(index, 'ARSET');
      const { items } = this.array(name, 'ARSET');
      let added = 0;
      for (const [offset, value] of values.entries()) {
        if (!items.has(start + offset)) added += 1;
        items.set(start + offset, String(value));
      }
      return added;
    }

    async arget(name: string, index: number): Promise<string | null> {
      return this.store.read(name, 'array', 'ARGET')?.items.get(position(index, 'ARGET')) ?? null;
    }

    async arlen(name: string): Promise<number> {
      const items = this.store.read(name, 'array', 'ARLEN')?.items;
      return items === undefined ? 0 : [...items.keys()].reduce((length, index) => Math.max(length, index + 1), 0);
    }

    async ardel(name: string, ...indices: number[]): Promise<number> {
      const items = this.store.read(name, 'array', 'ARDEL')?.items;
      if (items === undefined) return 0;
      const removed = indices.filter((index) => items.delete(position(index, 'ARDEL'))).length;
      this.store.dropIfEmpty(name);
      return removed;
    }

    async arring(name: string, size: number, ...values: RedisValue[]): Promise<number> {
      if (!Number.isSafeInteger(size) || size < 1) throw replyError('ARRING', 'ERR invalid ring size');
      const array = this.array(name, 'ARRING');
      for (const index of array.items.keys()) if (index >= size) array.items.delete(index);
      let last = 0;
      for (const value of values) {
        last = array.cursor % size;
        array.items.set(last, String(value));
        array.cursor = last + 1;
      }
      return last;
    }
  }
  return ArraysMockCommands;
}
