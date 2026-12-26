import { beforeEach, describe, expect, it } from 'vitest';
import type { RedisPort } from '../../../src/index.js';

export function describeClusterContract(current: () => RedisPort): void {
  describe('cluster', () => {
    let redis: RedisPort;

    beforeEach(() => {
      redis = current();
    });

    it('reports no cluster data outside cluster mode', async () => {
      expect(await redis.clusterInfo()).toBeNull();
      expect(await redis.clusterNodes()).toBeNull();
      expect(await redis.clusterSlots()).toBeNull();
      expect(await redis.clusterKeySlot('k')).toBeNull();
      expect(await redis.clusterCountKeysInSlot(1)).toBeNull();
      expect(await redis.clusterGetKeysInSlot(1, 5)).toBeNull();
    });
  });
}
