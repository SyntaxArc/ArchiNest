export interface ClusterNodeInfo {
  id: string;
  address: string;
  flags: string[];
  master: string | null;
  linkState: string;
  slots: [start: number, end: number][];
}

export interface ClusterSlotRange {
  start: number;
  end: number;
  nodes: { host: string; port: number }[];
}
