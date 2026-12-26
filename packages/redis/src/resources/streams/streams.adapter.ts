import { wire } from '../../internal/arguments.js';
import type { Redis } from 'ioredis';
import type { CommandHost } from '../../internal/command-base.js';
import { guarded } from '../../internal/error-mapping.js';
import type { Mixin } from '../../internal/mixin.js';
import type { RedisValue } from '../../ports/redis.types.js';
import { parseBatches, parseEntries } from './stream-replies.js';
import type { StreamsPort } from './streams.port.js';
import type {
  StreamBatch,
  StreamEntry,
  XAddOptions,
  XAutoClaimResult,
  XGroupCreateOptions,
  XPendingEntry,
  XPendingRangeOptions,
  XPendingSummary,
  XReadGroupOptions,
  XReadOptions,
} from './streams.types.js';

function readArguments(options: XReadGroupOptions): (string | number)[] {
  const args: (string | number)[] = [];
  if (options.count !== undefined) args.push('COUNT', options.count);
  if (options.maxCount !== undefined) args.push('MAXCOUNT', options.maxCount);
  if (options.maxSize !== undefined) args.push('MAXSIZE', options.maxSize);
  if (options.block !== undefined) args.push('BLOCK', options.block);
  if (options.claimMinIdleTime !== undefined) args.push('CLAIM', options.claimMinIdleTime);
  if (options.noAck === true) args.push('NOACK');
  return args;
}

function streamArguments(streams: Record<string, string>): string[] {
  return ['STREAMS', ...Object.keys(streams), ...Object.values(streams)];
}

export function StreamsMixin<TBase extends CommandHost>(Base: TBase): Mixin<TBase, StreamsPort> {
  class StreamsCommands extends Base implements StreamsPort {
    private send(client: Redis, command: string, args: RedisValue[]): Promise<unknown> {
      return client.call(command, ...args.map(wire));
    }

    private read(command: string, args: (string | number)[], block: number | undefined): Promise<StreamBatch[]> {
      return guarded(async () => {
        if (block === undefined) return parseBatches(await this.send(this.connection.writer, command, args));
        return this.connection.blocking(async (client) => parseBatches(await this.send(client, command, args)));
      });
    }

    async xadd(stream: string, fields: Record<string, RedisValue>, options: XAddOptions = {}): Promise<string> {
      const args: RedisValue[] = [stream];
      if (options.maxLen !== undefined) args.push('MAXLEN', options.approximate === true ? '~' : '=', options.maxLen);
      args.push(options.id ?? '*', ...Object.entries(fields).flatMap(([field, value]) => [field, wire(value)]));
      return guarded(async () => String(await this.send(this.connection.writer, 'XADD', args)));
    }

    async xlen(stream: string): Promise<number> {
      return guarded(async () => Number(await this.send(this.connection.reader, 'XLEN', [stream])));
    }

    async xrange(stream: string, start = '-', end = '+', count?: number): Promise<StreamEntry[]> {
      const args = [stream, start, end, ...(count === undefined ? [] : ['COUNT', count])];
      return guarded(async () => parseEntries(await this.send(this.connection.reader, 'XRANGE', args)));
    }

    async xrevrange(stream: string, end = '+', start = '-', count?: number): Promise<StreamEntry[]> {
      const args = [stream, end, start, ...(count === undefined ? [] : ['COUNT', count])];
      return guarded(async () => parseEntries(await this.send(this.connection.reader, 'XREVRANGE', args)));
    }

    async xtrim(stream: string, maxLen: number, approximate = false): Promise<number> {
      const args = [stream, 'MAXLEN', approximate ? '~' : '=', maxLen];
      return guarded(async () => Number(await this.send(this.connection.writer, 'XTRIM', args)));
    }

    async xdel(stream: string, ...ids: string[]): Promise<number> {
      return guarded(async () => Number(await this.send(this.connection.writer, 'XDEL', [stream, ...ids])));
    }

    async xread(streams: Record<string, string>, options: XReadOptions = {}): Promise<StreamBatch[]> {
      return this.read('XREAD', [...readArguments(options), ...streamArguments(streams)], options.block);
    }

    async xreadgroup(
      group: string,
      consumer: string,
      streams: Record<string, string>,
      options: XReadGroupOptions = {},
    ): Promise<StreamBatch[]> {
      const args = ['GROUP', group, consumer, ...readArguments(options), ...streamArguments(streams)];
      return this.read('XREADGROUP', args, options.block);
    }

    async xgroupCreate(stream: string, group: string, id = '$', options: XGroupCreateOptions = {}): Promise<boolean> {
      const args = ['CREATE', stream, group, id, ...(options.mkStream === true ? ['MKSTREAM'] : [])];
      return guarded(async () => (await this.send(this.connection.writer, 'XGROUP', args)) === 'OK');
    }

    async xgroupDestroy(stream: string, group: string): Promise<boolean> {
      return guarded(async () => Number(await this.send(this.connection.writer, 'XGROUP', ['DESTROY', stream, group])) > 0);
    }

    async xack(stream: string, group: string, ...ids: string[]): Promise<number> {
      return guarded(async () => Number(await this.send(this.connection.writer, 'XACK', [stream, group, ...ids])));
    }

    async xpending(stream: string, group: string): Promise<XPendingSummary> {
      return guarded(async () => {
        const [count, minId, maxId, consumers] = (await this.send(this.connection.writer, 'XPENDING', [stream, group])) as [
          number,
          string | null,
          string | null,
          [string, string][] | null,
        ];
        return {
          count: Number(count),
          minId,
          maxId,
          consumers: Object.fromEntries((consumers ?? []).map(([name, pending]) => [name, Number(pending)])),
        };
      });
    }

    async xpendingRange(stream: string, group: string, options: XPendingRangeOptions = {}): Promise<XPendingEntry[]> {
      const args: (string | number)[] = [stream, group];
      if (options.minIdleTime !== undefined) args.push('IDLE', options.minIdleTime);
      args.push(options.start ?? '-', options.end ?? '+', options.count ?? 10);
      if (options.consumer !== undefined) args.push(options.consumer);
      return guarded(async () => {
        const reply = (await this.send(this.connection.writer, 'XPENDING', args)) as [string, string, number, number][];
        return reply.map(([id, consumer, idle, deliveries]) => ({
          id,
          consumer,
          idleMs: Number(idle),
          deliveryCount: Number(deliveries),
        }));
      });
    }

    async xclaim(stream: string, group: string, consumer: string, minIdleTime: number, ids: string[]): Promise<StreamEntry[]> {
      const args = [stream, group, consumer, minIdleTime, ...ids];
      return guarded(async () => parseEntries(await this.send(this.connection.writer, 'XCLAIM', args)));
    }

    async xautoclaim(
      stream: string,
      group: string,
      consumer: string,
      minIdleTime: number,
      start = '0-0',
      count?: number,
    ): Promise<XAutoClaimResult> {
      const args = [stream, group, consumer, minIdleTime, start, ...(count === undefined ? [] : ['COUNT', count])];
      return guarded(async () => {
        const [cursor, entries] = (await this.send(this.connection.writer, 'XAUTOCLAIM', args)) as [string, unknown];
        return { cursor, entries: parseEntries(entries) };
      });
    }
  }
  return StreamsCommands;
}
