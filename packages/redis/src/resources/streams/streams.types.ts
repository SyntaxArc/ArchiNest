export interface StreamEntry {
  id: string;
  fields: Record<string, string> | null;
  idleMs?: number;
  deliveryCount?: number;
}

export interface StreamBatch {
  stream: string;
  entries: StreamEntry[];
}

export interface XReadOptions {
  count?: number;
  block?: number;
  maxCount?: number;
  maxSize?: number;
}

export interface XReadGroupOptions extends XReadOptions {
  noAck?: boolean;
  claimMinIdleTime?: number;
}

export interface XAddOptions {
  id?: string;
  maxLen?: number;
  approximate?: boolean;
}

export interface XGroupCreateOptions {
  mkStream?: boolean;
}

export interface XPendingSummary {
  count: number;
  minId: string | null;
  maxId: string | null;
  consumers: Record<string, number>;
}

export interface XPendingRangeOptions {
  start?: string;
  end?: string;
  count?: number;
  consumer?: string;
  minIdleTime?: number;
}

export interface XPendingEntry {
  id: string;
  consumer: string;
  idleMs: number;
  deliveryCount: number;
}

export interface XAutoClaimResult {
  cursor: string;
  entries: StreamEntry[];
}
