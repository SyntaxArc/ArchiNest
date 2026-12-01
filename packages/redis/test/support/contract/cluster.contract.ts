import { beforeEach, describe, expect, it } from 'vitest';
import type { RedisPort } from '../../../src/index.js';

export function describeClusterContract(current: () => RedisPort): void {
  describe('cluster', () => {
    let redis: RedisPort;

    beforeEach(() => {
      redis = current();
    });

    it('reports no cluster data outside cluster mode', async () => {
      expect(await redis.cluster.clusterInfo()).toBeNull();
      expect(await redis.cluster.clusterNodes()).toBeNull();
      expect(await redis.cluster.clusterSlots()).toBeNull();
      expect(await redis.cluster.clusterKeySlot('k')).toBeNull();
      expect(await redis.cluster.clusterCountKeysInSlot(1)).toBeNull();
      expect(await redis.cluster.clusterGetKeysInSlot(1, 5)).toBeNull();
    });
  });
}
