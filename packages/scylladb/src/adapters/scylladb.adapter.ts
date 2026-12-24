import { setTimeout as sleep } from 'node:timers/promises';
import { Logger } from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import type { Client, QueryOptions } from 'cassandra-driver';
import { BaseConfig, InvalidArgumentError, ServiceUnavailableError } from '@archinest/core';
import type { ScyllaDBConfigSection } from '@archinest/core';
import { buildClientOptions, consistencyOf } from '../internal/client-options.js';
import type { ScyllaDBClientOptions } from '../internal/client-options.js';
import { driver, prepareOnServer } from '../internal/driver.js';
import { toScyllaDBError } from '../internal/error-mapping.js';
import { collectPoolStats } from '../internal/pool-stats.js';
import { PreparedCache } from '../internal/prepared-cache.js';
import * as statements from '../internal/statements.js';
import { ScyllaDBPort } from '../ports/scylladb.port.js';
import type * as Scylla from '../ports/scylladb.types.js';

interface Connection {
  client: Client;
  options: ScyllaDBClientOptions;
}

const UNAVAILABLE = 'unavailable';

export class ScyllaDBAdapter extends ScyllaDBPort implements OnModuleDestroy {
  private readonly logger = new Logger(ScyllaDBAdapter.name);
  private readonly prepared: PreparedCache<Scylla.ScyllaDBPreparedStatement>;
  private connection: Connection | undefined;

  constructor(private readonly config: ScyllaDBConfigSection = BaseConfig.globalConfig().SCYLLADB) {
    super();
    const issues = config.validate();
    if (issues.length > 0) throw new InvalidArgumentError({ argumentName: 'config', reason: issues.join('; ') });
    this.prepared = new PreparedCache(config.PREPARED_CACHE.SIZE, config.PREPARED_CACHE.TTL_SECONDS);
  }

  static async create(config?: ScyllaDBConfigSection): Promise<ScyllaDBAdapter> {
    const adapter = new ScyllaDBAdapter(config);
    await adapter.connect();
    return adapter;
  }

  async connect(): Promise<void> {
    if (this.connection !== undefined) return;
    this.warnInsecureConnection();
    let client: Client | undefined;
    try {
      const options = await buildClientOptions(this.config);
      client = new driver.Client(options);
      await client.connect();
      this.connection = { client, options };
    } catch (error) {
      await client?.shutdown().catch(() => undefined);
      throw this.fail(error, 'connect');
    }
  }

  async close(): Promise<void> {
    const open = this.connection;
    this.connection = undefined;
    await open?.client.shutdown().catch((error: unknown) => this.logger.debug(`ScyllaDB cleanup failed: ${String(error)}`));
  }

  onModuleDestroy(): Promise<void> {
    return this.close();
  }

  getSession(): Client {
    return this.open().client;
  }

  isConnected(): boolean {
    return this.connection !== undefined;
  }

  async execute(query: string, params?: Scylla.ScyllaDBParams): Promise<Scylla.ScyllaDBResultSet> {
    return this.send('execute', query, params, false);
  }

  async executePrepared(statement: Scylla.ScyllaDBPreparedStatement, params?: Scylla.ScyllaDBParams): Promise<Scylla.ScyllaDBResultSet> {
    return this.send('executePrepared', statement.query, params, statement.isIdempotent);
  }

  async prepare(query: string): Promise<Scylla.ScyllaDBPreparedStatement> {
    const { client, options } = this.open();
    const load = async (): Promise<Scylla.ScyllaDBPreparedStatement> => {
      try {
        await prepareOnServer(client, options.policies.loadBalancing as NonNullable<typeof options.policies.loadBalancing>, query);
      } catch (error) {
        throw this.fail(error, 'prepare');
      }
      return { query, keyspace: client.keyspace ?? '', isIdempotent: false };
    };
    return this.config.PREPARED_CACHE.IS_ENABLED ? this.prepared.get(`${client.keyspace ?? ''}\n${query}`, load) : load();
  }

  async createKeyspace(keyspace: string, replicationFactor?: number): Promise<void> {
    const { query, singleReplica } = statements.createKeyspaceStatement(this.config, keyspace, replicationFactor);
    if (singleReplica) {
      this.logger.warn(`ScyllaDB keyspace ${keyspace} is created with replication factor 1: losing one node loses data; use at least 3 in production`);
    }
    await this.send('createKeyspace', query, undefined, true);
  }

  async dropKeyspace(keyspace: string): Promise<void> {
    await this.send('dropKeyspace', `DROP KEYSPACE IF EXISTS ${statements.identifier(keyspace, 'keyspace')}`, undefined, true);
  }

  async useKeyspace(keyspace: string): Promise<void> {
    await this.send('useKeyspace', `USE ${statements.identifier(keyspace, 'keyspace')}`, undefined, true);
  }

  async createTable(tableSchema: string): Promise<void> {
    await this.send('createTable', tableSchema, undefined, false);
  }

  async dropTable(table: string): Promise<void> {
    await this.send('dropTable', `DROP TABLE IF EXISTS ${statements.identifier(table, 'table')}`, undefined, true);
  }

  async insert(table: string, data: Readonly<Record<string, unknown>>, options: Scylla.ScyllaDBInsertOptions = {}): Promise<void> {
    const ifNotExists = options.ifNotExists ?? false;
    await this.dml('insert', statements.insertStatement(table, data, options.ttl, ifNotExists), !ifNotExists);
  }

  async select(table: string, options: Scylla.ScyllaDBSelectOptions = {}): Promise<Scylla.ScyllaDBRow[]> {
    const statement = statements.selectStatement(table, options.columns, options.conditions, options.limit);
    const result = await this.dml('select', statement, true);
    const rows: Scylla.ScyllaDBRow[] = [];
    try {
      for await (const row of result) rows.push(row as Scylla.ScyllaDBRow);
    } catch (error) {
      throw this.fail(error, 'select');
    }
    return rows;
  }

  async update(
    table: string,
    data: Readonly<Record<string, unknown>>,
    conditions: Readonly<Record<string, unknown>>,
    options: Scylla.ScyllaDBUpdateOptions = {},
  ): Promise<void> {
    await this.dml('update', statements.updateStatement(table, data, conditions, options.ttl), true);
  }

  async delete(table: string, conditions: Readonly<Record<string, unknown>>): Promise<void> {
    await this.dml('delete', statements.deleteStatement(table, conditions), true);
  }

  async count(table: string, conditions?: Readonly<Record<string, unknown>>): Promise<number> {
    const result = await this.dml('count', statements.countStatement(table, conditions), true);
    return Number(result.first()?.['count'] ?? 0);
  }

  async exists(table: string, conditions: Readonly<Record<string, unknown>>): Promise<boolean> {
    const result = await this.dml('exists', statements.existsStatement(table, conditions), true);
    return result.rowLength > 0;
  }

  async batchExecute(items: readonly Scylla.ScyllaDBBatchItem[], batchType: Scylla.ScyllaDBBatchType = 'LOGGED'): Promise<void> {
    if (items.length === 0 || !['LOGGED', 'UNLOGGED', 'COUNTER'].includes(batchType)) {
      throw new InvalidArgumentError({ argumentName: 'batch' });
    }
    const queries = items.map((item) => {
      if (typeof item === 'string') return { query: item };
      const [statement, params] = item;
      return { query: typeof statement === 'string' ? statement : statement.query, params: params as unknown[] };
    });
    const { client } = this.open();
    const settings = {
      prepare: queries.some((query) => 'params' in query),
      logged: batchType === 'LOGGED',
      counter: batchType === 'COUNTER',
      consistency: consistencyOf(this.config.CONSISTENCY_LEVEL),
    };
    await this.retried('batchExecute', false, () => client.batch(queries, settings));
  }

  async healthCheck(): Promise<Scylla.ScyllaDBHealth> {
    const open = this.connection;
    if (open === undefined) return { status: 'unhealthy', latencyMs: 0, error: UNAVAILABLE };
    const startedAt = performance.now();
    try {
      await open.client.execute('SELECT now() FROM system.local', [], { readTimeout: this.config.HEALTH_CHECK_TIMEOUT * 1000 });
    } catch (error) {
      this.logger.warn(`ScyllaDB health check failed: ${error instanceof Error ? error.name : 'unknown error'}`);
      return { status: 'unhealthy', latencyMs: 0, error: UNAVAILABLE };
    }
    return { status: 'healthy', latencyMs: performance.now() - startedAt, error: null };
  }

  async getPoolStats(): Promise<Scylla.ScyllaDBPoolStats> {
    if (!this.config.ENABLE_CONNECTION_POOL_MONITORING) {
      return { monitoringEnabled: false, message: 'Connection pool monitoring is disabled' };
    }
    try {
      return collectPoolStats(this.getSession());
    } catch (error) {
      this.logger.warn(`ScyllaDB pool statistics unavailable: ${error instanceof Error ? error.name : 'unknown error'}`);
      return { monitoringEnabled: true, error: UNAVAILABLE };
    }
  }

  private open(): Connection {
    if (this.connection === undefined) throw new ServiceUnavailableError({ service: 'ScyllaDB' });
    return this.connection;
  }

  private dml(operation: string, statement: statements.Statement, idempotent: boolean): Promise<Scylla.ScyllaDBResultSet> {
    if (!this.config.PREPARED_CACHE.IS_ENABLED) return this.send(operation, statement.query, statement.params, idempotent);
    return this.prepare(statement.query).then((prepared) => {
      prepared.isIdempotent = idempotent;
      return this.executePrepared(prepared, statement.params);
    });
  }

  private async send(
    operation: string,
    query: string,
    params: Scylla.ScyllaDBParams | undefined,
    idempotent: boolean,
  ): Promise<Scylla.ScyllaDBResultSet> {
    const { client } = this.open();
    const bound = params !== undefined && Object.keys(params).length > 0;
    const settings: QueryOptions = { prepare: bound, isIdempotent: idempotent };
    return this.retried(operation, idempotent, () => client.execute(query, bound ? (params as unknown[]) : [], settings));
  }

  private async retried<T>(operation: string, idempotent: boolean, request: () => Promise<T>): Promise<T> {
    const { options } = this.open();
    for (let retry = 0; ; retry += 1) {
      try {
        return await request();
      } catch (error) {
        const delay = options.policies.retry.delayFor(error, retry, idempotent);
        if (delay === undefined) throw this.fail(error, operation);
        await sleep(delay);
      }
    }
  }

  private fail(error: unknown, operation: string): Error {
    return toScyllaDBError(error, operation, this.config.REQUEST_TIMEOUT);
  }

  private warnInsecureConnection(): void {
    const { TLS, USERNAME } = this.config;
    if (USERNAME !== '' && !TLS.IS_ENABLED) {
      this.logger.warn('ScyllaDB credentials are sent in plain text: enable SCYLLADB__TLS__IS_ENABLED to encrypt the connection');
    }
    if (TLS.IS_ENABLED && TLS.VERIFY_MODE === 'CERT_NONE') {
      this.logger.warn('ScyllaDB TLS certificate verification is disabled: the server identity is not checked');
    }
  }
}
