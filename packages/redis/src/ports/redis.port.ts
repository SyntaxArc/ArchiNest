import type { ClusterPort } from '../resources/cluster/cluster.port.js';
import type { HashesPort } from '../resources/hashes/hashes.port.js';
import type { KeysPort } from '../resources/keys/keys.port.js';
import type { ListsPort } from '../resources/lists/lists.port.js';
import type { PubsubPort } from '../resources/pubsub/pubsub.port.js';
import type { RedisSearchHandlePort } from '../resources/search/search.port.js';
import type { SetsPort } from '../resources/sets/sets.port.js';
import type { SortedSetsPort } from '../resources/sorted-sets/sorted-sets.port.js';
import type { StreamsPort } from '../resources/streams/streams.port.js';
import type { StringsPort } from '../resources/strings/strings.port.js';
import type { RedisHealthResult, RedisPipeline } from './redis.types.js';

export abstract class RedisPort {
  abstract readonly keys: KeysPort;
  abstract readonly strings: StringsPort;
  abstract readonly hashes: HashesPort;
  abstract readonly lists: ListsPort;
  abstract readonly sets: SetsPort;
  abstract readonly sortedSets: SortedSetsPort;
  abstract readonly streams: StreamsPort;
  abstract readonly pubsub: PubsubPort;
  abstract readonly cluster: ClusterPort;
  abstract close(): Promise<void>;
  abstract ping(): Promise<boolean>;
  abstract flushDb(asynchronous?: boolean): Promise<boolean>;
  abstract configSet(name: string, value: string): Promise<boolean>;
  abstract configGet(pattern?: string): Promise<Record<string, string>>;
  abstract searchIndex(name: string): RedisSearchHandlePort;
  abstract listSearchIndexes(): Promise<string[]>;
  abstract getPipeline(transaction?: boolean): RedisPipeline;
  abstract check(key?: string): Promise<RedisHealthResult>;
}
