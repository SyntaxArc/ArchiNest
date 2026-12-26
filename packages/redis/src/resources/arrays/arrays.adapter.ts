import { wire } from '../../internal/arguments.js';
import type { CommandHost } from '../../internal/command-base.js';
import { guarded } from '../../internal/error-mapping.js';
import type { Mixin } from '../../internal/mixin.js';
import type { RedisValue } from '../../ports/redis.types.js';
import type { ArraysPort } from './arrays.port.js';

export function ArraysMixin<TBase extends CommandHost>(Base: TBase): Mixin<TBase, ArraysPort> {
  class ArraysCommands extends Base implements ArraysPort {
    async arset(name: string, index: number, ...values: RedisValue[]): Promise<number> {
      return guarded(async () => Number(await this.connection.writer.call('ARSET', name, index, ...values.map(wire))));
    }

    async arget(name: string, index: number): Promise<string | null> {
      return guarded(async () => (await this.connection.reader.call('ARGET', name, index)) as string | null);
    }

    async arlen(name: string): Promise<number> {
      return guarded(async () => Number(await this.connection.reader.call('ARLEN', name)));
    }

    async ardel(name: string, ...indices: number[]): Promise<number> {
      return guarded(async () => Number(await this.connection.writer.call('ARDEL', name, ...indices)));
    }

    async arring(name: string, size: number, ...values: RedisValue[]): Promise<number> {
      return guarded(async () => Number(await this.connection.writer.call('ARRING', name, size, ...values.map(wire))));
    }
  }
  return ArraysCommands;
}
