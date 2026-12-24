import { CacheError, RedisConfigSection } from '@archinest/core';
import { globMatcher } from '../internal/glob.js';
import { RedisPort } from '../ports/redis.port.js';
import type { ClientListOptions, RedisHealthResult } from '../ports/redis.types.js';
import type { RedisPipeline, RedisWatchScope } from '../ports/pipeline.types.js';
import { ArraysMock } from '../resources/arrays/arrays.mock.js';
import { ClusterMock } from '../resources/cluster/cluster.mock.js';
import { HashesMock } from '../resources/hashes/hashes.mock.js';
import { KeysMock } from '../resources/keys/keys.mock.js';
import { ListsMock } from '../resources/lists/lists.mock.js';
import { PubsubMock } from '../resources/pubsub/pubsub.mock.js';
import type { RedisSearchHandlePort } from '../resources/search/search.port.js';
import { SetsMock } from '../resources/sets/sets.mock.js';
import { SortedSetsMock } from '../resources/sorted-sets/sorted-sets.mock.js';
import { StreamsMock } from '../resources/streams/streams.mock.js';
import { StringsMock } from '../resources/strings/strings.mock.js';
import { deferredPipeline } from '../pipeline/deferred-transport.js';
import { RedisWatchError } from '../pipeline/redis-watch.error.js';
import { asArray } from '../internal/arguments.js';
import { MockStore, replyError } from './mock-store.js';

export interface RedisMockOptions {
  config?: RedisConfigSection;
  now?: () => number;
}

export class RedisMock extends RedisPort {
  readonly config: RedisConfigSection;
  readonly keys: KeysMock;
  readonly strings: StringsMock;
  readonly hashes: HashesMock;
  readonly lists: ListsMock;
  readonly sets: SetsMock;
  readonly sortedSets: SortedSetsMock;
  readonly streams: StreamsMock;
  readonly pubsub: PubsubMock;
  readonly cluster: ClusterMock;
  readonly arrays: ArraysMock;
  private readonly store: MockStore;

  constructor(options: RedisMockOptions = {}) {
    super();
    this.config = options.config ?? new RedisConfigSection();
    this.store = new MockStore(options.now ?? Date.now);
    this.keys = new KeysMock(this.store);
    this.strings = new StringsMock(this.store);
    this.hashes = new HashesMock(this.store);
    this.lists = new ListsMock(this.store);
    this.sets = new SetsMock(this.store);
    this.sortedSets = new SortedSetsMock(this.store);
    this.streams = new StreamsMock(this.store);
    this.pubsub = new PubsubMock(this.store);
    this.cluster = new ClusterMock(this.store, this.config);
    this.arrays = new ArraysMock(this.store);
  }

  now(): number {
    return this.store.now();
  }

  advanceTime(milliseconds: number): void {
    this.store.advanceTime(milliseconds);
  }

  get size(): number {
    return this.store.size;
  }

  async close(): Promise<void> {
    this.store.listeners.clear();
  }

  async backupStart(): Promise<string> {
    return this.unsupportedBackup();
  }

  async backupStatus(): Promise<Record<string, unknown>> {
    return this.unsupportedBackup();
  }

  async backupList(): Promise<string[]> {
    return this.unsupportedBackup();
  }

  async backupSeal(): Promise<string> {
    return this.unsupportedBackup();
  }

  async backupAbort(): Promise<string> {
    return this.unsupportedBackup();
  }

  async backupCleanup(): Promise<string> {
    return this.unsupportedBackup();
  }

  private unsupportedBackup(): never {
    throw new CacheError({ reason: 'node backups are not supported by the mock' });
  }

  async ping(): Promise<boolean> {
    return true;
  }

  async check(key = 'redis'): Promise<RedisHealthResult> {
    return { [key]: { status: 'up', mode: this.config.MODE, latencyMs: 0 } };
  }

  async flushDb(): Promise<boolean> {
    this.store.keyspace.clear();
    return true;
  }

  async configSet(name: string, value: string): Promise<boolean> {
    this.store.settings.set(name, value);
    return true;
  }

  async configGet(pattern = '*'): Promise<Record<string, string>> {
    const matches = globMatcher(pattern);
    return Object.fromEntries([...this.store.settings].filter(([name]) => matches(name)));
  }

  async clientList(options: ClientListOptions = {}): Promise<Record<string, string>[]> {
    const own = { id: '1', name: this.config.CLIENT_NAME, db: String(this.config.DATABASE) };
    const isListed = (options.type ?? 'normal') === 'normal' && (options.ids?.map(String).includes(own.id) ?? true);
    return isListed ? [own] : [];
  }

  async cmsInitByDim(key: string, width: number, depth: number): Promise<boolean> {
    if (!Number.isInteger(width) || !Number.isInteger(depth) || width <= 0 || depth <= 0) {
      throw replyError('CMS.INITBYDIM', 'CMS: invalid init arguments');
    }
    return this.createSketch(key, width, depth);
  }

  async cmsInitByProb(key: string, error: number, probability: number): Promise<boolean> {
    if (error <= 0 || error >= 1 || probability <= 0 || probability >= 1) {
      throw replyError('CMS.INITBYPROB', 'CMS: invalid overestimation or probability value');
    }
    return this.createSketch(key, Math.ceil(2 / error), Math.ceil(Math.log10(probability) / Math.log10(0.5)));
  }

  private createSketch(key: string, width: number, depth: number): boolean {
    if (this.store.slotOf(key) !== undefined) throw replyError('CMS.INITBYDIM', 'CMS: key already exists');
    this.store.obtain(key, 'cms', 'CMS.INITBYDIM', () => ({ width, depth }));
    return true;
  }

  searchIndex(name: string): RedisSearchHandlePort {
    throw new CacheError({ reason: 'RediSearch is not supported by the mock', index: name });
  }

  async listSearchIndexes(): Promise<string[]> {
    throw new CacheError({ reason: 'RediSearch is not supported by the mock' });
  }

  getPipeline(): RedisPipeline {
    return deferredPipeline(this);
  }

  async watch<T>(keys: string | string[], work: (watched: RedisWatchScope) => Promise<T>): Promise<T> {
    const watched = asArray(keys);
    if (watched.length === 0) throw new CacheError({ reason: 'watch() needs at least one key' });
    const before = watched.map((key) => this.store.stateOf(key));
    const isUnchanged = (): boolean => watched.every((key, index) => this.store.stateOf(key) === before[index]);
    const guard = (): void => {
      if (!isUnchanged()) throw new RedisWatchError();
    };
    const { keys: keyCommands, strings, hashes, lists, sets, sortedSets, streams, arrays, pubsub } = this;
    return work({
      keys: keyCommands,
      strings,
      hashes,
      lists,
      sets,
      sortedSets,
      streams,
      arrays,
      pubsub,
      multi: () => deferredPipeline(this, guard),
    });
  }
}
