import { CacheError } from '@archinest/core';
import { scanArguments } from '../../internal/arguments.js';
import type { CommandHost } from '../../internal/command-base.js';
import { guarded, toCacheError } from '../../internal/error-mapping.js';
import type { Mixin } from '../../internal/mixin.js';
import { scriptsOf } from '../../internal/scripts.js';
import type { ScanOptions, ScanPage } from '../../ports/redis.types.js';
import type { KeysPort } from './keys.port.js';
import type { BlessFlag, TypeName } from './keys.types.js';

export function KeysMixin<TBase extends CommandHost>(Base: TBase): Mixin<TBase, KeysPort> {
  class KeysCommands extends Base implements KeysPort {
    async exists(...keys: string[]): Promise<number> {
      if (keys.length === 0) return 0;
      return guarded(async () => {
        const parts = await this.connection.perSlot(keys, (group) => this.connection.reader.exists(...group));
        return parts.reduce((sum, part) => sum + part.result, 0);
      });
    }

    async delete(...keys: string[]): Promise<number> {
      if (keys.length === 0) return 0;
      return guarded(async () => {
        const parts = await this.connection.perSlot(keys, (group) => this.connection.writer.del(...group));
        return parts.reduce((sum, part) => sum + part.result, 0);
      });
    }

    async unlink(...keys: string[]): Promise<number> {
      if (keys.length === 0) return 0;
      return guarded(async () => {
        const parts = await this.connection.perSlot(keys, (group) => this.connection.writer.unlink(...group));
        return parts.reduce((sum, part) => sum + part.result, 0);
      });
    }

    async keys(pattern = '*'): Promise<string[]> {
      return guarded(async () => {
        if (!this.connection.isCluster) return this.connection.reader.keys(pattern);
        const lists = await Promise.all(this.connection.masters().map((node) => node.keys(pattern)));
        return lists.flat();
      });
    }

    async type(key: string): Promise<TypeName> {
      return guarded(() => this.connection.reader.type(key));
    }

    async ttl(key: string): Promise<number> {
      return guarded(() => this.connection.reader.ttl(key));
    }

    async pttl(key: string): Promise<number> {
      return guarded(() => this.connection.reader.pttl(key));
    }

    async expire(key: string, seconds: number): Promise<boolean> {
      return guarded(async () => (await this.connection.writer.expire(key, seconds)) === 1);
    }

    async pexpire(key: string, milliseconds: number): Promise<boolean> {
      return guarded(async () => (await this.connection.writer.pexpire(key, milliseconds)) === 1);
    }

    async persist(key: string): Promise<boolean> {
      return guarded(async () => (await this.connection.writer.persist(key)) === 1);
    }

    async scan(cursor = '0', options: ScanOptions = {}): Promise<ScanPage> {
      if (this.connection.isCluster) {
        throw new CacheError({ reason: 'scan() needs a single node; use scanIter() in cluster mode' });
      }
      return guarded(async () => {
        const [next, items] = (await this.connection.reader.call('SCAN', cursor, ...scanArguments(options))) as [
          string,
          string[],
        ];
        return { cursor: String(next), items };
      });
    }

    async *scanIter(options: ScanOptions = {}): AsyncIterable<string> {
      const nodes = this.connection.isCluster ? this.connection.masters() : [this.connection.reader];
      for (const node of nodes) {
        const stream = node.scanStream({ match: options.match, count: options.count, type: options.type });
        try {
          for await (const page of stream) yield* page as string[];
        } catch (error) {
          throw toCacheError(error);
        }
      }
    }

    async deleteIfEquals(key: string, value: string): Promise<boolean> {
      return guarded(async () => (await scriptsOf(this.connection.writer).archinestDeleteIfEquals(key, value)) === 1);
    }

    async pexpireIfEquals(key: string, value: string, milliseconds: number): Promise<boolean> {
      return guarded(
        async () =>
          (await scriptsOf(this.connection.writer).archinestPexpireIfEquals(key, value, String(milliseconds))) === 1,
      );
    }

    async blessGet(key: string): Promise<string[]> {
      return guarded(async () => ((await this.connection.reader.call('BLESS', 'GET', key)) as unknown[]).map(String));
    }

    async blessSet(key: string, flag: BlessFlag): Promise<number> {
      return guarded(async () => Number(await this.connection.writer.call('BLESS', 'SET', key, flag)));
    }

    async blessClear(key: string, flag: BlessFlag): Promise<number> {
      return guarded(async () => Number(await this.connection.writer.call('BLESS', 'CLEAR', key, flag)));
    }

    async blessScan(cursor: string, flag: BlessFlag, options: { count?: number } = {}): Promise<ScanPage> {
      const count = options.count === undefined ? [] : ['COUNT', String(options.count)];
      return guarded(async () => {
        const reply = await this.connection.reader.call('BLESS', 'SCAN', cursor, flag, ...count);
        const [next, items] = reply as [string, string[]];
        return { cursor: String(next), items };
      });
    }
  }
  return KeysCommands;
}
