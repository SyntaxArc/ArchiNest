import { wire } from '../../internal/arguments.js';
import type { CommandHost } from '../../internal/command-base.js';
import { guarded } from '../../internal/error-mapping.js';
import type { Mixin } from '../../internal/mixin.js';
import type { RedisValue } from '../../ports/redis.types.js';
import type { ListsPort } from './lists.port.js';
import type { ListBatch, ListSide } from './lists.types.js';

function batchArguments(batch: ListBatch | undefined): string[] {
  if (batch === undefined) return [];
  return [batch.exactly === true ? 'EXACTLY' : 'COUNT', String(batch.count), batch.ordering];
}

export function ListsMixin<TBase extends CommandHost>(Base: TBase): Mixin<TBase, ListsPort> {
  class ListsCommands extends Base implements ListsPort {
    async llen(name: string): Promise<number> {
      return guarded(() => this.connection.reader.llen(name));
    }

    async lpush(name: string, ...values: RedisValue[]): Promise<number> {
      return guarded(() => this.connection.writer.lpush(name, ...values.map(wire)));
    }

    async rpush(name: string, ...values: RedisValue[]): Promise<number> {
      return guarded(() => this.connection.writer.rpush(name, ...values.map(wire)));
    }

    async lpop(name: string): Promise<string | null>;
    async lpop(name: string, count: number): Promise<string[] | null>;
    async lpop(name: string, count?: number): Promise<string | string[] | null> {
      return guarded<string | string[] | null>(() =>
        count === undefined ? this.connection.writer.lpop(name) : this.connection.writer.lpop(name, count),
      );
    }

    async rpop(name: string): Promise<string | null>;
    async rpop(name: string, count: number): Promise<string[] | null>;
    async rpop(name: string, count?: number): Promise<string | string[] | null> {
      return guarded<string | string[] | null>(() =>
        count === undefined ? this.connection.writer.rpop(name) : this.connection.writer.rpop(name, count),
      );
    }

    async lrange(name: string, start: number, end: number): Promise<string[]> {
      return guarded(() => this.connection.reader.lrange(name, start, end));
    }

    async lrem(name: string, count: number, value: RedisValue): Promise<number> {
      return guarded(() => this.connection.writer.lrem(name, count, wire(value)));
    }

    async lset(name: string, index: number, value: RedisValue): Promise<boolean> {
      return guarded(async () => (await this.connection.writer.lset(name, index, wire(value))) === 'OK');
    }

    async lmovem(source: string, destination: string, from: ListSide, to: ListSide, batch?: ListBatch): Promise<string[] | null> {
      const args = [source, destination, from, to, ...batchArguments(batch)];
      return guarded(async () => (await this.connection.writer.call('LMOVEM', ...args)) as string[] | null);
    }

    async blmovem(
      source: string,
      destination: string,
      from: ListSide,
      to: ListSide,
      timeoutSeconds: number,
      batch?: ListBatch,
    ): Promise<string[] | null> {
      const args = [source, destination, from, to, String(timeoutSeconds), ...batchArguments(batch)];
      return guarded(async () =>
        this.connection.blocking(async (client) => (await client.call('BLMOVEM', ...args)) as string[] | null),
      );
    }
  }
  return ListsCommands;
}
