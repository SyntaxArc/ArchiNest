import { toCacheError } from '../../internal/error-mapping.js';
import { globMatcher } from '../../internal/glob.js';
import type { Listener, MockStore } from '../../mocks/mock-store.js';
import { PubsubPort } from './pubsub.port.js';
import type { PubSubHandler, RedisSubscription } from './pubsub.types.js';

export class PubsubMock extends PubsubPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async spublish(channel: string, message: string): Promise<number> {
    let delivered = 0;
    for (const listener of [...this.store.listeners]) {
      if (listener.shardChannels?.includes(channel) === true) {
        this.deliver(listener, message, channel);
        delivered += 1;
      }
    }
    return delivered;
  }

  async ssubscribe(channels: string | string[], handler: PubSubHandler): Promise<RedisSubscription> {
    const shardChannels = Array.isArray(channels) ? channels : [channels];
    return this.register({ channels: [], patterns: [], shardChannels, handler });
  }

  async publish(channel: string, message: string): Promise<number> {
    let delivered = 0;
    for (const listener of [...this.store.listeners]) {
      if (listener.channels.includes(channel)) {
        this.deliver(listener, message, channel);
        delivered += 1;
      }
      for (const pattern of listener.patterns) {
        if (globMatcher(pattern)(channel)) {
          this.deliver(listener, message, channel, pattern);
          delivered += 1;
        }
      }
    }
    return delivered;
  }

  private deliver(listener: Listener, message: string, channel: string, pattern?: string): void {
    try {
      listener.handler(message, channel, pattern);
    } catch (error) {
      void toCacheError(error);
    }
  }

  async pubsubChannels(pattern = '*'): Promise<string[]> {
    const matches = globMatcher(pattern);
    const active = new Set<string>();
    for (const listener of this.store.listeners) for (const channel of listener.channels) active.add(channel);
    return [...active].filter(matches);
  }

  private register(listener: Listener): RedisSubscription {
    this.store.listeners.add(listener);
    return {
      unsubscribe: async () => {
        this.store.listeners.delete(listener);
      },
    };
  }

  async subscribe(channels: string | string[], handler: PubSubHandler): Promise<RedisSubscription> {
    return this.register({ channels: Array.isArray(channels) ? channels : [channels], patterns: [], handler });
  }

  async psubscribe(patterns: string | string[], handler: PubSubHandler): Promise<RedisSubscription> {
    return this.register({ channels: [], patterns: Array.isArray(patterns) ? patterns : [patterns], handler });
  }
}
