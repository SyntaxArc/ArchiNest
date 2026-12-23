import type { Cluster, Redis } from 'ioredis';
import { ClientSideCache, createReplyCache } from './client-cache.js';
import type { RedisClientCacheOptions } from './client-cache.js';

export interface ClientCacheHandle {
  close(): void;
}

export function cacheCluster(
  cluster: Cluster,
  options: RedisClientCacheOptions,
  onError: (error: unknown) => void,
): ClientCacheHandle {
  const replies = createReplyCache(options);
  const caches = new Map<Redis, ClientSideCache>();
  const attach = (node: Redis): void => {
    if (!caches.has(node)) caches.set(node, new ClientSideCache(node, options, onError, replies));
  };
  const detach = (node: Redis): void => {
    caches.get(node)?.close();
    caches.delete(node);
  };
  for (const node of cluster.nodes('all')) attach(node);
  cluster.on('+node', attach);
  cluster.on('-node', detach);
  return {
    close: () => {
      cluster.off('+node', attach);
      cluster.off('-node', detach);
      for (const node of caches.keys()) detach(node);
    },
  };
}
