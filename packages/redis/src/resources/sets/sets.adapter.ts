import { scanArguments } from '../../internal/arguments.js';
import type { RedisConnection } from '../../internal/connection.js';
import { guarded, toCacheError } from '../../internal/error-mapping.js';
import type { RedisValue, ScanOptions, ScanPage } from '../../ports/redis.types.js';
import { SetsPort } from './sets.port.js';

export class SetsAdapter extends SetsPort {
  constructor(private readonly connection: RedisConnection) {
    super();
  }

  async sadd(name: string, ...values: RedisValue[]): Promise<number> {
    if (values.length === 0) return 0;
    return guarded(() => this.connection.writer.sadd(name, ...values.map(String)));
  }

  async srem(name: string, ...values: RedisValue[]): Promise<number> {
    if (values.length === 0) return 0;
    return guarded(() => this.connection.writer.srem(name, ...values.map(String)));
  }

  async scard(name: string): Promise<number> {
    return guarded(() => this.connection.reader.scard(name));
  }

  async sismember(name: string, value: RedisValue): Promise<boolean> {
    return guarded(async () => (await this.connection.reader.sismember(name, String(value))) === 1);
  }

  async smembers(name: string): Promise<Set<string>> {
    return guarded(async () => new Set(await this.connection.reader.smembers(name)));
  }

  async spop(name: string): Promise<string | null>;
  async spop(name: string, count: number): Promise<string[]>;
  async spop(name: string, count?: number): Promise<string | string[] | null> {
    return guarded(async () => {
      if (count === undefined) return this.connection.writer.spop(name);
      return (await this.connection.writer.spop(name, count)) ?? [];
    });
  }

  async sunion(...keys: string[]): Promise<Set<string>> {
    if (keys.length === 0) return new Set();
    return guarded(async () => new Set(await this.connection.reader.sunion(...keys)));
  }

  async sscan(name: string, cursor = '0', options: ScanOptions = {}): Promise<ScanPage> {
    return guarded(async () => {
      const [next, items] = (await this.connection.reader.call('SSCAN', name, cursor, ...scanArguments(options))) as [
        string,
        string[],
      ];
      return { cursor: String(next), items };
    });
  }

  async *sscanIter(name: string, options: ScanOptions = {}): AsyncIterable<string> {
    const stream = this.connection.reader.sscanStream(name, { match: options.match, count: options.count });
    try {
      for await (const page of stream) yield* page as string[];
    } catch (error) {
      throw toCacheError(error);
    }
  }
}
