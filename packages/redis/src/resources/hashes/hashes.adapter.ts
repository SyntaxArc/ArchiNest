import { wire, wireFields } from '../../internal/arguments.js';
import type { CommandHost } from '../../internal/command-base.js';
import { guarded, toCacheError } from '../../internal/error-mapping.js';
import type { Mixin } from '../../internal/mixin.js';
import type { RedisValue, ScanOptions } from '../../ports/redis.types.js';
import type { HashesPort } from './hashes.port.js';

export function HashesMixin<TBase extends CommandHost>(Base: TBase): Mixin<TBase, HashesPort> {
  class HashesCommands extends Base implements HashesPort {
    async hset(name: string, field: string, value: RedisValue): Promise<number>;
    async hset(name: string, mapping: Record<string, RedisValue>): Promise<number>;
    async hset(name: string, fieldOrMapping: string | Record<string, RedisValue>, value?: RedisValue): Promise<number> {
      return guarded(() =>
        typeof fieldOrMapping === 'string'
          ? this.connection.writer.hset(name, fieldOrMapping, wire(value as RedisValue))
          : this.connection.writer.hset(name, wireFields(fieldOrMapping)),
      );
    }

    async hget(name: string, field: string): Promise<string | null> {
      return guarded(() => this.connection.reader.hget(name, field));
    }

    async hgetBuffer(name: string, field: string): Promise<Buffer | null> {
      return guarded(() => this.connection.reader.hgetBuffer(name, field));
    }

    async hmget(name: string, ...fields: string[]): Promise<(string | null)[]> {
      if (fields.length === 0) return [];
      return guarded(() => this.connection.reader.hmget(name, ...fields));
    }

    async hgetall(name: string): Promise<Record<string, string>> {
      return guarded(() => this.connection.reader.hgetall(name));
    }

    async hdel(name: string, ...fields: string[]): Promise<number> {
      if (fields.length === 0) return 0;
      return guarded(() => this.connection.writer.hdel(name, ...fields));
    }

    async hexists(name: string, field: string): Promise<boolean> {
      return guarded(async () => (await this.connection.reader.hexists(name, field)) === 1);
    }

    async hkeys(name: string): Promise<string[]> {
      return guarded(() => this.connection.reader.hkeys(name));
    }

    async hvals(name: string): Promise<string[]> {
      return guarded(() => this.connection.reader.hvals(name));
    }

    async hlen(name: string): Promise<number> {
      return guarded(() => this.connection.reader.hlen(name));
    }

    async hincrBy(name: string, field: string, amount = 1): Promise<number> {
      return guarded(() => this.connection.writer.hincrby(name, field, amount));
    }

    async *hscanIter(name: string, options: ScanOptions = {}): AsyncIterable<[string, string]> {
      const stream = this.connection.reader.hscanStream(name, { match: options.match, count: options.count });
      try {
        for await (const page of stream) {
          const flat = page as string[];
          for (let index = 0; index + 1 < flat.length; index += 2) {
            yield [flat[index] as string, flat[index + 1] as string];
          }
        }
      } catch (error) {
        throw toCacheError(error);
      }
    }
  }
  return HashesCommands;
}
