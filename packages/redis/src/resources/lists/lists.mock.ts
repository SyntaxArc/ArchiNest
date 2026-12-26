import type { Mixin } from '../../internal/mixin.js';
import type { MockHost } from '../../mocks/mock-base.js';
import { replyError, resolveRange } from '../../mocks/mock-store.js';
import type { RedisValue } from '../../ports/redis.types.js';
import type { ListsPort } from './lists.port.js';
import type { ListBatch, ListSide } from './lists.types.js';

export function ListsMockMixin<TBase extends MockHost>(Base: TBase): Mixin<TBase, ListsPort> {
  class ListsMockCommands extends Base implements ListsPort {
    async llen(name: string): Promise<number> {
      return this.store.read(name, 'list', 'LLEN')?.length ?? 0;
    }

    async lpush(name: string, ...values: RedisValue[]): Promise<number> {
      const list = this.store.obtain(name, 'list', 'LPUSH', () => []);
      for (const value of values) list.unshift(String(value));
      const { length } = list;
      this.store.wake();
      return length;
    }

    async rpush(name: string, ...values: RedisValue[]): Promise<number> {
      const list = this.store.obtain(name, 'list', 'RPUSH', () => []);
      for (const value of values) list.push(String(value));
      const { length } = list;
      this.store.wake();
      return length;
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
      const list = this.store.read(name, 'list', command);
      if (list === undefined) return null;
      const taken = take(list, Math.min(count ?? 1, list.length));
      this.store.dropIfEmpty(name);
      return count === undefined ? (taken[0] ?? null) : taken;
    }

    async lrange(name: string, start: number, end: number): Promise<string[]> {
      const list = this.store.read(name, 'list', 'LRANGE') ?? [];
      const range = resolveRange(start, end, list.length);
      return range === null ? [] : list.slice(range[0], range[1] + 1);
    }

    async lrem(name: string, count: number, value: RedisValue): Promise<number> {
      const list = this.store.read(name, 'list', 'LREM');
      if (list === undefined) return 0;
      const target = String(value);
      const indexes = list.flatMap((item, index) => (item === target ? [index] : []));
      const doomed = count === 0 ? indexes : count > 0 ? indexes.slice(0, count) : indexes.slice(count);
      for (const index of [...doomed].reverse()) list.splice(index, 1);
      this.store.dropIfEmpty(name);
      return doomed.length;
    }

    async lset(name: string, index: number, value: RedisValue): Promise<boolean> {
      const list = this.store.read(name, 'list', 'LSET');
      if (list === undefined) throw replyError('LSET', 'ERR no such key');
      const position = index < 0 ? list.length + index : index;
      if (position < 0 || position >= list.length) throw replyError('LSET', 'ERR index out of range');
      list[position] = String(value);
      return true;
    }

    private move(source: string, destination: string, from: ListSide, to: ListSide, batch?: ListBatch): string[] | undefined {
      const list = this.store.read(source, 'list', 'LMOVEM');
      const wanted = batch?.count ?? 1;
      const required = batch?.exactly === true ? wanted : 1;
      if (list === undefined || list.length < required) return undefined;
      this.store.read(destination, 'list', 'LMOVEM');
      const amount = Math.min(wanted, list.length);
      const taken = from === 'LEFT' ? list.splice(0, amount) : list.splice(list.length - amount, amount);
      const popped = from === 'LEFT' ? taken : [...taken].reverse();
      const oneByOne = to === 'LEFT' ? [...popped].reverse() : popped;
      const moved = batch?.ordering === 'BULK' ? taken : oneByOne;
      const target = this.store.obtain(destination, 'list', 'LMOVEM', () => []);
      if (to === 'LEFT') target.unshift(...moved);
      else target.push(...moved);
      this.store.dropIfEmpty(source);
      this.store.wake();
      return moved;
    }

    private checkBatch(batch: ListBatch | undefined): void {
      if (batch !== undefined && (!Number.isInteger(batch.count) || batch.count <= 0)) {
        throw replyError('LMOVEM', 'ERR count should be greater than 0');
      }
    }

    async lmovem(source: string, destination: string, from: ListSide, to: ListSide, batch?: ListBatch): Promise<string[] | null> {
      this.checkBatch(batch);
      return this.move(source, destination, from, to, batch) ?? (batch?.exactly === true ? null : []);
    }

    async blmovem(
      source: string,
      destination: string,
      from: ListSide,
      to: ListSide,
      timeoutSeconds: number,
      batch?: ListBatch,
    ): Promise<string[] | null> {
      this.checkBatch(batch);
      const attempt = (): string[] | undefined => this.move(source, destination, from, to, batch);
      return (await this.store.waitFor(attempt, timeoutSeconds * 1000)) ?? null;
    }
  }
  return ListsMockCommands;
}
