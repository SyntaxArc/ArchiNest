import type { Client } from 'cassandra-driver';
import type {
  ScyllaDBBatchItem,
  ScyllaDBBatchType,
  ScyllaDBHealth,
  ScyllaDBInsertOptions,
  ScyllaDBParams,
  ScyllaDBPoolStats,
  ScyllaDBPreparedStatement,
  ScyllaDBResultSet,
  ScyllaDBRow,
  ScyllaDBSelectOptions,
  ScyllaDBUpdateOptions,
} from './scylladb.types.js';

export abstract class ScyllaDBPort {
  abstract execute(query: string, params?: ScyllaDBParams): Promise<ScyllaDBResultSet>;

  abstract prepare(query: string): Promise<ScyllaDBPreparedStatement>;

  abstract executePrepared(statement: ScyllaDBPreparedStatement, params?: ScyllaDBParams): Promise<ScyllaDBResultSet>;

  abstract createKeyspace(keyspace: string, replicationFactor?: number): Promise<void>;

  abstract dropKeyspace(keyspace: string): Promise<void>;

  abstract useKeyspace(keyspace: string): Promise<void>;

  abstract createTable(tableSchema: string): Promise<void>;

  abstract dropTable(table: string): Promise<void>;

  abstract insert(table: string, data: Readonly<Record<string, unknown>>, options?: ScyllaDBInsertOptions): Promise<void>;

  abstract select(table: string, options?: ScyllaDBSelectOptions): Promise<ScyllaDBRow[]>;

  abstract update(
    table: string,
    data: Readonly<Record<string, unknown>>,
    conditions: Readonly<Record<string, unknown>>,
    options?: ScyllaDBUpdateOptions,
  ): Promise<void>;

  abstract delete(table: string, conditions: Readonly<Record<string, unknown>>): Promise<void>;

  abstract batchExecute(statements: readonly ScyllaDBBatchItem[], batchType?: ScyllaDBBatchType): Promise<void>;

  abstract getSession(): Client;

  abstract isConnected(): boolean;

  abstract healthCheck(): Promise<ScyllaDBHealth>;

  abstract count(table: string, conditions?: Readonly<Record<string, unknown>>): Promise<number>;

  abstract exists(table: string, conditions: Readonly<Record<string, unknown>>): Promise<boolean>;

  abstract getPoolStats(): Promise<ScyllaDBPoolStats>;
}
