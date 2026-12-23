import { Command } from 'ioredis';
import type { Redis } from 'ioredis';
import { ReplyCache } from './reply-cache.js';

export interface RedisClientCacheOptions {
  maxSize?: number;
  trackingMode?: 'OPTIN' | 'OPTOUT';
  cachePredicate?: (command: string, keys: string[]) => boolean;
}

const INVALIDATION_CHANNEL = '__redis__:invalidate';
const DEFAULT_MAX_SIZE = 10_000;
const CACHEABLE = new Set([
  'get', 'mget', 'getrange', 'strlen', 'exists', 'type',
  'hget', 'hgetall', 'hmget', 'hkeys', 'hvals', 'hlen', 'hexists',
  'lrange', 'lindex', 'llen',
  'smembers', 'sismember', 'scard',
  'zrange', 'zscore', 'zcard', 'zrank',
]);
const CLEARING = new Set(['flushdb', 'flushall', 'select', 'swapdb']);

type Send = (command: Command, stream?: unknown) => unknown;

export function createReplyCache(options: RedisClientCacheOptions): ReplyCache {
  return new ReplyCache(options.maxSize ?? DEFAULT_MAX_SIZE);
}

export class ClientSideCache {
  private readonly send: Send;
  private invalidations: Redis | undefined;
  private tracking: Promise<boolean> | undefined;
  private closed = false;

  constructor(
    private readonly client: Redis,
    private readonly options: RedisClientCacheOptions,
    private readonly onError: (error: unknown) => void,
    private readonly replies: ReplyCache = createReplyCache(options),
  ) {
    const target = client as unknown as { sendCommand: Send };
    const original = target.sendCommand;
    this.send = (command, stream) => original.call(client, command, stream);
    target.sendCommand = (command, stream) => this.intercept(command, stream);
    client.on('close', () => this.reset());
  }

  close(): void {
    this.closed = true;
    this.reset();
  }

  private reset(): void {
    this.tracking = undefined;
    this.replies.clear();
    const subscriber = this.invalidations;
    this.invalidations = undefined;
    subscriber?.disconnect();
  }

  private intercept(command: Command, stream: unknown): unknown {
    const name = command.name.toLowerCase();
    const keys = command.getKeys().map(String);
    if (!CACHEABLE.has(name)) {
      if (CLEARING.has(name)) this.replies.clear();
      else if (keys.length > 0) this.replies.invalidate(keys);
      return this.send(command, stream);
    }
    const eligible =
      stream === undefined &&
      !this.closed &&
      Boolean((command as unknown as { replyEncoding?: string | null }).replyEncoding) &&
      (this.options.cachePredicate?.(name.toUpperCase(), keys) ?? true);
    if (!eligible) return this.send(command, stream);
    const id = JSON.stringify([name, command.args]);
    const hit = this.replies.get(id);
    if (hit !== undefined) {
      command.resolve(hit.value);
      return command.promise;
    }
    return this.read(command, id, keys);
  }

  private async read(command: Command, id: string, keys: string[]): Promise<unknown> {
    if (!(await this.ensureTracking())) return this.send(command);
    const pending = this.replies.begin(keys);
    try {
      if (this.options.trackingMode !== 'OPTOUT') {
        void Promise.resolve(this.send(new Command('client', ['CACHING', 'YES']))).catch(this.onError);
      }
      const value = await this.send(command);
      this.replies.complete(pending, id, value);
      return value;
    } finally {
      this.replies.abandon(pending);
    }
  }

  private ensureTracking(): Promise<boolean> {
    this.tracking ??= this.startTracking().catch((error: unknown) => {
      this.onError(error);
      this.reset();
      return false;
    });
    return this.tracking;
  }

  private async startTracking(): Promise<boolean> {
    const subscriber = this.client.duplicate({ protocol: 2, lazyConnect: true, autoResubscribe: false });
    this.invalidations = subscriber;
    subscriber.on('error', this.onError);
    await subscriber.connect();
    const target = await subscriber.client('ID');
    subscriber.on('messageBuffer', (_channel: Buffer, keys: unknown) => {
      if (Array.isArray(keys)) this.replies.invalidate(keys.map(String));
      else this.replies.clear();
    });
    subscriber.on('close', () => {
      if (this.invalidations === subscriber) this.reset();
    });
    await subscriber.subscribe(INVALIDATION_CHANNEL);
    const mode = this.options.trackingMode ?? 'OPTIN';
    await this.send(new Command('client', ['TRACKING', 'ON', 'REDIRECT', target, mode], { replyEncoding: 'utf8' }));
    return true;
  }
}
