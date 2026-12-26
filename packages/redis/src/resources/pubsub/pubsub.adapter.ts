import type { Redis } from 'ioredis';
import { asArray } from '../../internal/arguments.js';
import type { CommandHost } from '../../internal/command-base.js';
import { describeError, guarded, toCacheError } from '../../internal/error-mapping.js';
import type { Mixin } from '../../internal/mixin.js';
import { groupBySlot } from '../cluster/key-slot.js';
import type { PubsubPort } from './pubsub.port.js';
import type { PubSubHandler, RedisSubscription } from './pubsub.types.js';

export function PubsubMixin<TBase extends CommandHost>(Base: TBase): Mixin<TBase, PubsubPort> {
  class PubsubCommands extends Base implements PubsubPort {
    async publish(channel: string, message: string): Promise<number> {
      return guarded(() => this.connection.writer.publish(channel, message));
    }

    async spublish(channel: string, message: string): Promise<number> {
      return guarded(async () => Number(await this.connection.writer.call('SPUBLISH', channel, message)));
    }

    async ssubscribe(channels: string | string[], handler: PubSubHandler): Promise<RedisSubscription> {
      const groups = [...groupBySlot(asArray(channels), (name) => name).values()];
      const subscriptions: RedisSubscription[] = [];
      try {
        for (const group of groups) subscriptions.push(await this.subscribeShard(group, handler));
      } catch (error) {
        await Promise.allSettled(subscriptions.map((subscription) => subscription.unsubscribe()));
        throw error;
      }
      return {
        unsubscribe: async () => {
          await Promise.all(subscriptions.map((subscription) => subscription.unsubscribe()));
        },
      };
    }

    private async subscribeShard(names: string[], handler: PubSubHandler): Promise<RedisSubscription> {
      const owner = await guarded(() => this.connection.shardOwner(names[0] as string));
      return this.attach(
        (subscriber) => subscriber.on('smessage', (channel: string, message: string) => handler(message, channel)),
        (subscriber) => subscriber.ssubscribe(...names),
        (subscriber) => subscriber.sunsubscribe(...names),
        owner,
      );
    }

    async pubsubChannels(pattern = '*'): Promise<string[]> {
      return guarded(async () => (await this.connection.writer.pubsub('CHANNELS', pattern)) as string[]);
    }

    async subscribe(channels: string | string[], handler: PubSubHandler): Promise<RedisSubscription> {
      const names = asArray(channels);
      return this.attach(
        (subscriber) => subscriber.on('message', (channel: string, message: string) => handler(message, channel)),
        (subscriber) => subscriber.subscribe(...names),
        (subscriber) => subscriber.unsubscribe(...names),
      );
    }

    async psubscribe(patterns: string | string[], handler: PubSubHandler): Promise<RedisSubscription> {
      const names = asArray(patterns);
      return this.attach(
        (subscriber) =>
          subscriber.on('pmessage', (pattern: string, channel: string, message: string) =>
            handler(message, channel, pattern),
          ),
        (subscriber) => subscriber.psubscribe(...names),
        (subscriber) => subscriber.punsubscribe(...names),
      );
    }

    private async attach(
      listen: (subscriber: Redis) => unknown,
      start: (subscriber: Redis) => Promise<unknown>,
      stop: (subscriber: Redis) => Promise<unknown>,
      node?: Redis,
    ): Promise<RedisSubscription> {
      const subscriber = node === undefined ? this.connection.duplicate() : node.duplicate({ lazyConnect: false });
      this.connection.subscribers.add(subscriber);
      subscriber.on('error', (error: Error) => this.logger.warn(`Redis subscriber error: ${describeError(error)}`));
      const typed = subscriber as Redis;
      listen(typed);
      try {
        await guarded(() => start(typed));
      } catch (error) {
        this.connection.subscribers.delete(subscriber);
        subscriber.disconnect();
        throw error;
      }
      return {
        unsubscribe: async () => {
          if (!this.connection.subscribers.delete(subscriber)) return;
          try {
            await stop(typed);
          } catch (error) {
            subscriber.disconnect();
            throw toCacheError(error);
          }
          subscriber.disconnect();
        },
      };
    }
  }
  return PubsubCommands;
}
