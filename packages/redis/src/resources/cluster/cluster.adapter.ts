import type { RedisConnection } from '../../internal/connection.js';
import { guarded } from '../../internal/error-mapping.js';
import { parseClusterNodes, parseClusterSlots, parseInfo } from '../../internal/replies.js';
import { ClusterPort } from './cluster.port.js';
import type { ClusterNodeInfo, ClusterSlotRange } from './cluster.types.js';
import { keySlot } from './key-slot.js';

export class ClusterAdapter extends ClusterPort {
  constructor(private readonly connection: RedisConnection) {
    super();
  }

  async clusterInfo(): Promise<Record<string, string> | null> {
    return guarded(async () =>
      this.connection.anyMaster(async (node) => parseInfo(String(await node.cluster('INFO')))),
    );
  }

  async clusterNodes(): Promise<ClusterNodeInfo[] | null> {
    return guarded(async () =>
      this.connection.anyMaster(async (node) => parseClusterNodes(String(await node.cluster('NODES')))),
    );
  }

  async clusterSlots(): Promise<ClusterSlotRange[] | null> {
    return guarded(async () =>
      this.connection.anyMaster(async (node) => parseClusterSlots(await node.cluster('SLOTS'))),
    );
  }

  async clusterKeySlot(key: string): Promise<number | null> {
    return this.connection.isCluster ? keySlot(key) : null;
  }

  async clusterCountKeysInSlot(slot: number): Promise<number | null> {
    if (!this.connection.isCluster) return null;
    return guarded(async () => {
      const counts = await Promise.all(
        this.connection.masters().map(async (node) => Number(await node.cluster('COUNTKEYSINSLOT', slot))),
      );
      return counts.reduce((sum, count) => sum + count, 0);
    });
  }

  async clusterGetKeysInSlot(slot: number, count: number): Promise<string[] | null> {
    if (!this.connection.isCluster) return null;
    return guarded(async () => {
      const found: string[] = [];
      for (const node of this.connection.masters()) {
        const keys = (await node.cluster('GETKEYSINSLOT', slot, count - found.length)) as string[];
        found.push(...keys);
        if (found.length >= count) break;
      }
      return found;
    });
  }
}
