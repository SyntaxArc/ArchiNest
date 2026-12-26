import { scanArguments, wire } from '../../internal/arguments.js';
import type { CommandHost } from '../../internal/command-base.js';
import type { RedisConnection } from '../../internal/connection.js';
import { guarded, toCacheError } from '../../internal/error-mapping.js';
import type { Mixin } from '../../internal/mixin.js';
import type { RedisValue, ScanOptions, ScanPage } from '../../ports/redis.types.js';
import type { SetsPort } from './sets.port.js';
import type { MemberExpireOptions, SetAddExpiryOptions, SetCardOptions, SetUnionCardOptions } from './sets.types.js';

function memberArguments(members: RedisValue[]): (string | Buffer)[] {
  return ['MEMBERS', String(members.length), ...members.map(wire)];
}

function addArguments(options: SetAddExpiryOptions): string[] {
  const args: string[] = [];
  if (options.mnx === true) args.push('MNX');
  if (options.mxx === true) args.push('MXX');
  if (options.ex !== undefined) args.push('EX', String(options.ex));
  if (options.px !== undefined) args.push('PX', String(options.px));
  if (options.exat !== undefined) args.push('EXAT', String(options.exat));
  if (options.pxat !== undefined) args.push('PXAT', String(options.pxat));
  if (options.keepTtl === true) args.push('KEEPTTL');
  return args;
}

function conditionArguments(options: MemberExpireOptions): string[] {
  const flags = [
    ['NX', options.nx],
    ['XX', options.xx],
    ['GT', options.gt],
    ['LT', options.lt],
  ] as const;
  return flags.filter(([, enabled]) => enabled === true).map(([flag]) => flag);
}

export function SetsMixin<TBase extends CommandHost>(Base: TBase): Mixin<TBase, SetsPort> {
  class SetsCommands extends Base implements SetsPort {
    async sadd(name: string, ...values: RedisValue[]): Promise<number> {
      if (values.length === 0) return 0;
      return guarded(() => this.connection.writer.sadd(name, ...values.map(wire)));
    }

    async srem(name: string, ...values: RedisValue[]): Promise<number> {
      if (values.length === 0) return 0;
      return guarded(() => this.connection.writer.srem(name, ...values.map(wire)));
    }

    async scard(name: string): Promise<number> {
      return guarded(() => this.connection.reader.scard(name));
    }

    async sismember(name: string, value: RedisValue): Promise<boolean> {
      return guarded(async () => (await this.connection.reader.sismember(name, wire(value))) === 1);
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

    async saddex(name: string, members: RedisValue[], options: SetAddExpiryOptions = {}): Promise<boolean> {
      if (members.length === 0) return false;
      const args = [name, ...addArguments(options), ...memberArguments(members)];
      return guarded(async () => Number(await this.connection.writer.call('SADDEX', ...args)) === 1);
    }

    async sexpire(name: string, seconds: number, members: RedisValue[], options: MemberExpireOptions = {}): Promise<number[]> {
      return this.expireMembers('SEXPIRE', name, seconds, members, options);
    }

    async spexpire(name: string, milliseconds: number, members: RedisValue[], options: MemberExpireOptions = {}): Promise<number[]> {
      return this.expireMembers('SPEXPIRE', name, milliseconds, members, options);
    }

    async sexpireat(name: string, unixSeconds: number, members: RedisValue[], options: MemberExpireOptions = {}): Promise<number[]> {
      return this.expireMembers('SEXPIREAT', name, unixSeconds, members, options);
    }

    async spexpireat(name: string, unixMilliseconds: number, members: RedisValue[], options: MemberExpireOptions = {}): Promise<number[]> {
      return this.expireMembers('SPEXPIREAT', name, unixMilliseconds, members, options);
    }

    async sttl(name: string, ...members: RedisValue[]): Promise<number[]> {
      return this.memberCodes(this.connection.reader, 'STTL', [name], members);
    }

    async spttl(name: string, ...members: RedisValue[]): Promise<number[]> {
      return this.memberCodes(this.connection.reader, 'SPTTL', [name], members);
    }

    async sexpiretime(name: string, ...members: RedisValue[]): Promise<number[]> {
      return this.memberCodes(this.connection.reader, 'SEXPIRETIME', [name], members);
    }

    async spexpiretime(name: string, ...members: RedisValue[]): Promise<number[]> {
      return this.memberCodes(this.connection.reader, 'SPEXPIRETIME', [name], members);
    }

    async spersist(name: string, ...members: RedisValue[]): Promise<number[]> {
      return this.memberCodes(this.connection.writer, 'SPERSIST', [name], members);
    }

    private expireMembers(
      command: string,
      name: string,
      time: number,
      members: RedisValue[],
      options: MemberExpireOptions,
    ): Promise<number[]> {
      return this.memberCodes(this.connection.writer, command, [name, String(time), ...conditionArguments(options)], members);
    }

    private async memberCodes(
      client: RedisConnection['writer'],
      command: string,
      head: string[],
      members: RedisValue[],
    ): Promise<number[]> {
      if (members.length === 0) return [];
      return guarded(async () => ((await client.call(command, ...head, ...memberArguments(members))) as number[]).map(Number));
    }

    async sdiffcard(keys: string[], options: SetCardOptions = {}): Promise<number> {
      if (keys.length === 0) return 0;
      const args = [String(keys.length), ...keys, 'LIMIT', String(options.limit ?? 0)];
      return guarded(async () => Number(await this.connection.reader.call('SDIFFCARD', ...args)));
    }

    async sunioncard(keys: string[], options: SetUnionCardOptions = {}): Promise<number> {
      if (keys.length === 0) return 0;
      const approx = options.approx === true ? ['APPROX'] : [];
      const args = [String(keys.length), ...keys, ...approx, 'LIMIT', String(options.limit ?? 0)];
      return guarded(async () => Number(await this.connection.reader.call('SUNIONCARD', ...args)));
    }
  }
  return SetsCommands;
}
