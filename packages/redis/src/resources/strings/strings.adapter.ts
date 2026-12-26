import { setArguments, wire, wireFields } from '../../internal/arguments.js';
import type { CommandHost } from '../../internal/command-base.js';
import { guarded } from '../../internal/error-mapping.js';
import { incrExArguments, parseIncrExResult, validateIncrEx } from '../../internal/increx.js';
import type { Mixin } from '../../internal/mixin.js';
import { scriptsOf } from '../../internal/scripts.js';
import type { RedisValue } from '../../ports/redis.types.js';
import { groupBySlot } from '../cluster/key-slot.js';
import type { StringsPort } from './strings.port.js';
import type { BitRangeOptions, IncrExOptions, IncrExResult, SetOptions } from './strings.types.js';

export function StringsMixin<TBase extends CommandHost>(Base: TBase): Mixin<TBase, StringsPort> {
  class StringsCommands extends Base implements StringsPort {
    async get(key: string): Promise<string | null> {
      return guarded(() => this.connection.reader.get(key));
    }

    async getBuffer(key: string): Promise<Buffer | null> {
      return guarded(() => this.connection.reader.getBuffer(key));
    }

    async set(key: string, value: RedisValue, options: SetOptions & { get: true }): Promise<string | null>;
    async set(key: string, value: RedisValue, options?: SetOptions): Promise<boolean>;
    async set(key: string, value: RedisValue, options: SetOptions = {}): Promise<boolean | string | null> {
      return guarded(async () => {
        const reply = await this.connection.writer.call('SET', key, wire(value), ...setArguments(options));
        return options.get === true ? (reply as string | null) : reply === 'OK';
      });
    }

    async getSet(key: string, value: RedisValue): Promise<string | null> {
      return guarded(async () => (await this.connection.writer.call('SET', key, wire(value), 'GET')) as string | null);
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
      const entries = Object.entries(wireFields(mapping));
      if (entries.length === 0) return true;
      return guarded(async () => {
        const groups = this.connection.isCluster ? [...groupBySlot(entries, ([key]) => key).values()] : [entries];
        const replies = await Promise.all(groups.map((group) => this.connection.writer.mset(Object.fromEntries(group))));
        return replies.every((reply) => reply === 'OK');
      });
    }

    async append(key: string, value: RedisValue): Promise<number> {
      return guarded(() => this.connection.writer.append(key, wire(value)));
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

    async bitRangeIntArray(key: string, start: number, end: number, options: BitRangeOptions = {}): Promise<number[]> {
      const args = [key, String(start), String(end)];
      if (options.unit !== undefined) args.push(options.unit);
      if (options.limit !== undefined) args.push('LIMIT', String(options.limit));
      if (options.zeros === true) args.push('ZEROS');
      return guarded(async () => ((await this.connection.reader.call('BITRANGEINTARRAY', ...args)) as number[]).map(Number));
    }
  }
  return StringsCommands;
}
