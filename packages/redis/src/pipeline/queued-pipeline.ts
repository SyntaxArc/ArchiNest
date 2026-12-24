import { wire } from '../internal/arguments.js';
import { toCacheError } from '../internal/error-mapping.js';
import type { RedisCommandResources, RedisPipeline } from '../ports/pipeline.types.js';
import type { RedisValue } from '../ports/redis.types.js';
import type { SetOptions } from '../resources/strings/strings.types.js';

type Invocation = () => Promise<unknown>;

export interface PipelineTransport {
  readonly resources: RedisCommandResources;
  submit(invoke: Invocation): Promise<unknown>;
  call(command: string, args: (string | Buffer)[]): Promise<unknown>;
  flush(): Promise<void>;
}

export class QueuedPipeline implements RedisPipeline {
  readonly keys: RedisCommandResources['keys'];
  readonly strings: RedisCommandResources['strings'];
  readonly hashes: RedisCommandResources['hashes'];
  readonly lists: RedisCommandResources['lists'];
  readonly sets: RedisCommandResources['sets'];
  readonly sortedSets: RedisCommandResources['sortedSets'];
  readonly streams: RedisCommandResources['streams'];
  readonly arrays: RedisCommandResources['arrays'];
  readonly pubsub: RedisCommandResources['pubsub'];
  private readonly results: Promise<unknown>[] = [];

  constructor(private readonly transport: PipelineTransport) {
    const { resources } = transport;
    this.keys = this.queueing(resources.keys);
    this.strings = this.queueing(resources.strings);
    this.hashes = this.queueing(resources.hashes);
    this.lists = this.queueing(resources.lists);
    this.sets = this.queueing(resources.sets);
    this.sortedSets = this.queueing(resources.sortedSets);
    this.streams = this.queueing(resources.streams);
    this.arrays = this.queueing(resources.arrays);
    this.pubsub = this.queueing(resources.pubsub);
  }

  private queueing<T extends object>(resource: T): T {
    return new Proxy(resource, {
      get: (target, name): unknown => {
        const member: unknown = Reflect.get(target, name);
        if (typeof member !== 'function') return member;
        const command = member as (...args: unknown[]) => Promise<unknown>;
        return (...args: unknown[]) => this.track(this.transport.submit(() => command.apply(target, args)));
      },
    });
  }

  private track(result: Promise<unknown>): Promise<unknown> {
    this.results.push(result);
    result.catch(() => undefined);
    return result;
  }

  private queued(_result: Promise<unknown>): this {
    return this;
  }

  set(key: string, value: RedisValue, options?: SetOptions): this {
    return this.queued(this.strings.set(key, value, options));
  }

  get(key: string): this {
    return this.queued(this.strings.get(key));
  }

  delete(...keys: string[]): this {
    return this.queued(this.keys.delete(...keys));
  }

  expire(key: string, seconds: number): this {
    return this.queued(this.keys.expire(key, seconds));
  }

  pexpire(key: string, milliseconds: number): this {
    return this.queued(this.keys.pexpire(key, milliseconds));
  }

  incrBy(key: string, amount?: number): this {
    return this.queued(this.strings.incrBy(key, amount));
  }

  hset(name: string, mapping: Record<string, RedisValue>): this {
    return this.queued(this.hashes.hset(name, mapping));
  }

  hget(name: string, field: string): this {
    return this.queued(this.hashes.hget(name, field));
  }

  hdel(name: string, ...fields: string[]): this {
    return this.queued(this.hashes.hdel(name, ...fields));
  }

  lpush(name: string, ...values: RedisValue[]): this {
    return this.queued(this.lists.lpush(name, ...values));
  }

  rpush(name: string, ...values: RedisValue[]): this {
    return this.queued(this.lists.rpush(name, ...values));
  }

  sadd(name: string, ...values: RedisValue[]): this {
    return this.queued(this.sets.sadd(name, ...values));
  }

  srem(name: string, ...values: RedisValue[]): this {
    return this.queued(this.sets.srem(name, ...values));
  }

  zadd(name: string, members: Record<string, number>): this {
    return this.queued(this.sortedSets.zadd(name, members));
  }

  zrem(name: string, ...members: string[]): this {
    return this.queued(this.sortedSets.zrem(name, ...members));
  }

  publish(channel: string, message: string): this {
    return this.queued(this.pubsub.publish(channel, message));
  }

  call(command: string, ...args: RedisValue[]): this {
    return this.queued(this.track(this.transport.call(command, args.map(wire))));
  }

  async exec(): Promise<unknown[]> {
    const results = this.results.splice(0);
    const [flushed] = await Promise.allSettled([this.transport.flush()]);
    const settled = await Promise.allSettled(results);
    const failed = [flushed, ...settled].find((outcome) => outcome.status === 'rejected');
    if (failed !== undefined) throw toCacheError(failed.reason);
    return settled.map((outcome) => (outcome as PromiseFulfilledResult<unknown>).value);
  }
}
