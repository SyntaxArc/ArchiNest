import type { ArraysPort } from '../resources/arrays/arrays.port.js';
import type { HashesPort } from '../resources/hashes/hashes.port.js';
import type { KeysPort } from '../resources/keys/keys.port.js';
import type { ListsPort } from '../resources/lists/lists.port.js';
import type { PubsubPort } from '../resources/pubsub/pubsub.port.js';
import type { SetsPort } from '../resources/sets/sets.port.js';
import type { SortedSetsPort } from '../resources/sorted-sets/sorted-sets.port.js';
import type { StreamsPort } from '../resources/streams/streams.port.js';
import type { StringsPort } from '../resources/strings/strings.port.js';
import type { RedisValue } from './redis.types.js';

export interface RedisDataCommands
  extends
    KeysPort,
    StringsPort,
    HashesPort,
    ListsPort,
    SetsPort,
    SortedSetsPort,
    StreamsPort,
    ArraysPort,
    Pick<PubsubPort, 'publish' | 'spublish' | 'pubsubChannels'> {}

export interface RedisWatchScope extends RedisDataCommands {
  multi(): RedisPipeline;
}

type Queued<TCommand, TPipeline> = TCommand extends {
  (...args: infer First): unknown;
  (...args: infer Second): unknown;
}
  ? { (...args: First): TPipeline; (...args: Second): TPipeline }
  : never;

type QueuedCommands<TCommands, TPipeline> = {
  [Name in keyof TCommands as TCommands[Name] extends (...args: never[]) => Promise<unknown> ? Name : never]: Queued<
    TCommands[Name],
    TPipeline
  >;
};

export interface RedisPipeline extends QueuedCommands<RedisDataCommands, RedisPipeline> {
  call(command: string, ...args: RedisValue[]): this;
  exec(): Promise<unknown[]>;
}
