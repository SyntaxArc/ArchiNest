import type { ClusterNodeInfo, ClusterSlotRange } from './cluster.types.js';

export abstract class ClusterPort {
  abstract clusterInfo(): Promise<Record<string, string> | null>;
  abstract clusterNodes(): Promise<ClusterNodeInfo[] | null>;
  abstract clusterSlots(): Promise<ClusterSlotRange[] | null>;
  abstract clusterKeySlot(key: string): Promise<number | null>;
  abstract clusterCountKeysInSlot(slot: number): Promise<number | null>;
  abstract clusterGetKeysInSlot(slot: number, count: number): Promise<string[] | null>;
}
