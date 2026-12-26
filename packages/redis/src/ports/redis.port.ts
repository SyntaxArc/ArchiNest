import type { ArraysPort } from '../resources/arrays/arrays.port.js';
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
import type { RedisPipeline, RedisWatchScope } from './pipeline.types.js';
import type { ClientListOptions, RedisHealthResult, SketchOptions } from './redis.types.js';

export interface RedisPort
  extends
    KeysPort,
    StringsPort,
    HashesPort,
    ListsPort,
    SetsPort,
    SortedSetsPort,
    StreamsPort,
    PubsubPort,
    ClusterPort,
    ArraysPort {}

export abstract class RedisPort {
  abstract close(): Promise<void>;
  abstract backupStart(): Promise<string>;
  abstract backupStatus(): Promise<Record<string, unknown>>;
  abstract backupList(): Promise<string[]>;
  abstract backupSeal(): Promise<string>;
  abstract backupAbort(): Promise<string>;
  abstract backupCleanup(): Promise<string>;
  abstract ping(): Promise<boolean>;
  abstract flushDb(asynchronous?: boolean): Promise<boolean>;
  abstract configSet(name: string, value: string): Promise<boolean>;
  abstract configGet(pattern?: string): Promise<Record<string, string>>;
  abstract clientList(options?: ClientListOptions): Promise<Record<string, string>[]>;
  abstract cmsInitByDim(key: string, width: number, depth: number, options?: SketchOptions): Promise<boolean>;
  abstract cmsInitByProb(key: string, error: number, probability: number, options?: SketchOptions): Promise<boolean>;
  abstract searchIndex(name: string): RedisSearchHandlePort;
  abstract listSearchIndexes(): Promise<string[]>;
  abstract getPipeline(transaction?: boolean): RedisPipeline;
  abstract watch<T>(keys: string | string[], work: (watched: RedisWatchScope) => Promise<T>): Promise<T>;
  abstract check(key?: string): Promise<RedisHealthResult>;
}
