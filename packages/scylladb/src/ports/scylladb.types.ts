import type { types } from 'cassandra-driver';

export type ScyllaDBResultSet = types.ResultSet;

export type ScyllaDBRow = types.Row;

export type ScyllaDBParams = readonly unknown[] | Readonly<Record<string, unknown>>;

export interface ScyllaDBPreparedStatement {
  readonly query: string;
  readonly keyspace: string;
  isIdempotent: boolean;
}

export type ScyllaDBBatchItem = string | readonly [string | ScyllaDBPreparedStatement, ScyllaDBParams];

export type ScyllaDBBatchType = 'LOGGED' | 'UNLOGGED' | 'COUNTER';

export interface ScyllaDBInsertOptions {
  ttl?: number;
  ifNotExists?: boolean;
}

export interface ScyllaDBSelectOptions {
  columns?: readonly string[];
  conditions?: Readonly<Record<string, unknown>>;
  limit?: number;
}

export interface ScyllaDBUpdateOptions {
  ttl?: number;
}

export interface ScyllaDBHealth {
  status: 'healthy' | 'unhealthy';
  latencyMs: number;
  error: string | null;
}

export interface ScyllaDBHostPoolStats {
  host: string;
  openConnections: number;
  inFlightQueries: number;
}

export interface ScyllaDBPoolStats {
  monitoringEnabled: boolean;
  message?: string;
  error?: string;
  hosts?: ScyllaDBHostPoolStats[];
  totalHosts?: number;
  totalOpenConnections?: number;
  totalInFlightQueries?: number;
}
