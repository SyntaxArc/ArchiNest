import { RedisMode } from '@archinest/core';
import type { Mixin } from '../../internal/mixin.js';
import type { MockHost } from '../../mocks/mock-base.js';
import type { ClusterPort } from './cluster.port.js';
import type { ClusterNodeInfo, ClusterSlotRange } from './cluster.types.js';
import { keySlot } from './key-slot.js';

export function ClusterMockMixin<TBase extends MockHost>(Base: TBase): Mixin<TBase, ClusterPort> {
  class ClusterMockCommands extends Base implements ClusterPort {
    private get clustered(): boolean {
      return this.config.MODE === RedisMode.Cluster;
    }

    async clusterInfo(): Promise<Record<string, string> | null> {
      if (!this.clustered) return null;
      return {
        cluster_state: 'ok',
        cluster_slots_assigned: '16384',
        cluster_slots_ok: '16384',
        cluster_slots_pfail: '0',
        cluster_slots_fail: '0',
        cluster_known_nodes: '1',
        cluster_size: '1',
      };
    }

    async clusterNodes(): Promise<ClusterNodeInfo[] | null> {
      if (!this.clustered) return null;
      return [
        {
          id: '0000000000000000000000000000000000000001',
          address: '127.0.0.1:6379',
          flags: ['myself', 'master'],
          master: null,
          linkState: 'connected',
          slots: [[0, 16383]],
        },
      ];
    }

    async clusterSlots(): Promise<ClusterSlotRange[] | null> {
      if (!this.clustered) return null;
      return [{ start: 0, end: 16383, nodes: [{ host: '127.0.0.1', port: 6379 }] }];
    }

    async clusterKeySlot(key: string): Promise<number | null> {
      return this.clustered ? keySlot(key) : null;
    }

    async clusterCountKeysInSlot(slot: number): Promise<number | null> {
      if (!this.clustered) return null;
      this.store.sweep();
      return [...this.store.keyspace.keys()].filter((key) => keySlot(key) === slot).length;
    }

    async clusterGetKeysInSlot(slot: number, count: number): Promise<string[] | null> {
      if (!this.clustered) return null;
      this.store.sweep();
      return [...this.store.keyspace.keys()].filter((key) => keySlot(key) === slot).slice(0, count);
    }
  }
  return ClusterMockCommands;
}
