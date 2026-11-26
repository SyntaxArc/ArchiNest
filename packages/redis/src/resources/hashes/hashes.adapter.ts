import { stringify } from '../../internal/arguments.js';
import type { RedisConnection } from '../../internal/connection.js';
import { guarded } from '../../internal/error-mapping.js';
import type { RedisValue } from '../../ports/redis.types.js';
import { HashesPort } from './hashes.port.js';

export class HashesAdapter extends HashesPort {
  constructor(private readonly connection: RedisConnection) {
    super();
  }

  async hset(name: string, field: string, value: RedisValue): Promise<number>;
  async hset(name: string, mapping: Record<string, RedisValue>): Promise<number>;
  async hset(name: string, fieldOrMapping: string | Record<string, RedisValue>, value?: RedisValue): Promise<number> {
    return guarded(() =>
      typeof fieldOrMapping === 'string'
        ? this.connection.writer.hset(name, fieldOrMapping, String(value))
        : this.connection.writer.hset(name, stringify(fieldOrMapping)),
    );
  }

  async hget(name: string, field: string): Promise<string | null> {
    return guarded(() => this.connection.reader.hget(name, field));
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
}
