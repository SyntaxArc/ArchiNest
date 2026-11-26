import type { Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { asArray } from '../../internal/arguments.js';
import type { RedisConnection } from '../../internal/connection.js';
import { describeError, guarded, toCacheError } from '../../internal/error-mapping.js';
import { PubsubPort } from './pubsub.port.js';
import type { PubSubHandler, RedisSubscription } from './pubsub.types.js';

export class PubsubAdapter extends PubsubPort {
  constructor(
    private readonly connection: RedisConnection,
    private readonly logger: Logger,
  ) {
    super();
  }

  async publish(channel: string, message: string): Promise<number> {
    return guarded(() => this.connection.writer.publish(channel, message));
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
  ): Promise<RedisSubscription> {
    const subscriber = this.connection.duplicate();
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
