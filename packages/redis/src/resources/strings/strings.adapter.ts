import { setArguments, stringify } from '../../internal/arguments.js';
import type { RedisConnection } from '../../internal/connection.js';
import { guarded } from '../../internal/error-mapping.js';
import { incrExArguments, parseIncrExResult, validateIncrEx } from '../../internal/increx.js';
import { scriptsOf } from '../../internal/scripts.js';
import type { RedisValue } from '../../ports/redis.types.js';
import { groupBySlot } from '../cluster/key-slot.js';
import { StringsPort } from './strings.port.js';
import type { IncrExOptions, IncrExResult, SetOptions } from './strings.types.js';

export class StringsAdapter extends StringsPort {
  constructor(private readonly connection: RedisConnection) {
    super();
  }

  async get(key: string): Promise<string | null> {
    return guarded(() => this.connection.reader.get(key));
  }

  async set(key: string, value: RedisValue, options: SetOptions = {}): Promise<boolean> {
    return guarded(
      async () => (await this.connection.writer.call('SET', key, String(value), ...setArguments(options))) === 'OK',
    );
  }

  async getSet(key: string, value: RedisValue): Promise<string | null> {
    return guarded(async () => (await this.connection.writer.call('SET', key, String(value), 'GET')) as string | null);
  }

  async getDel(key: string): Promise<string | null> {
    return guarded(() => this.connection.writer.getdel(key));
  }

  async mget(...keys: string[]): Promise<(string | null)[]> {
    if (keys.length === 0) return [];
    return guarded(async () => {
      const indexed = keys.map((key, index) => ({ key, index }));
      const values: (string | null)[] = new Array<string | null>(keys.length).fill(null);
      if (!this.connection.isCluster) return this.connection.reader.mget(...keys);
      const groups = [...groupBySlot(indexed, (entry) => entry.key).values()];
      await Promise.all(
        groups.map(async (group) => {
          const found = await this.connection.reader.mget(...group.map((entry) => entry.key));
          group.forEach((entry, position) => {
            values[entry.index] = found[position] ?? null;
          });
        }),
      );
      return values;
    });
  }

  async mset(mapping: Record<string, RedisValue>): Promise<boolean> {
    const entries = Object.entries(stringify(mapping));
    if (entries.length === 0) return true;
    return guarded(async () => {
      const groups = this.connection.isCluster ? [...groupBySlot(entries, ([key]) => key).values()] : [entries];
      const replies = await Promise.all(groups.map((group) => this.connection.writer.mset(Object.fromEntries(group))));
      return replies.every((reply) => reply === 'OK');
    });
  }

  async append(key: string, value: RedisValue): Promise<number> {
    return guarded(() => this.connection.writer.append(key, String(value)));
  }

  async incrBy(key: string, amount = 1): Promise<number> {
    return guarded(() => this.connection.writer.incrby(key, amount));
  }

  async decrBy(key: string, amount = 1): Promise<number> {
    return guarded(() => this.connection.writer.decrby(key, amount));
  }

  async incrByFloat(key: string, amount: number): Promise<number> {
    return guarded(async () => Number(await this.connection.writer.incrbyfloat(key, amount)));
  }

  async increx(key: string, options: IncrExOptions = {}): Promise<IncrExResult> {
    validateIncrEx(options);
    return guarded(async () =>
      parseIncrExResult(await scriptsOf(this.connection.writer).archinestIncrex(key, ...incrExArguments(options))),
    );
  }
}
