import type { PubSubHandler, RedisSubscription } from './pubsub.types.js';

export abstract class PubsubPort {
  abstract publish(channel: string, message: string): Promise<number>;
  abstract pubsubChannels(pattern?: string): Promise<string[]>;
  abstract subscribe(channels: string | string[], handler: PubSubHandler): Promise<RedisSubscription>;
  abstract psubscribe(patterns: string | string[], handler: PubSubHandler): Promise<RedisSubscription>;
}
