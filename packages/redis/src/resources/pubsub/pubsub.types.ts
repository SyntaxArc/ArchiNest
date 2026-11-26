export type PubSubHandler = (message: string, channel: string, pattern?: string) => void;

export interface RedisSubscription {
  unsubscribe(): Promise<void>;
}
