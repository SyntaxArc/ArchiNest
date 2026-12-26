import { randomUUID } from 'node:crypto';
import { Injectable, Module } from '@nestjs/common';
import type { DynamicModule, Provider } from '@nestjs/common';
import {
  TransactionRunner,
  ScopedTransactionRunner,
  DatabaseConstraintError,
  DatabaseQueryError,
  DeletableEntity,
  UpdatableEntity,
  getTransactionRunnerToken,
  isDefaultDatabase,
  searchInMemory,
} from '@archinest/core';
import type { DatabaseType, SearchQuery, SearchResult, TransactionRequest } from '@archinest/core';
import { getTypeOrmAdapterToken } from '../data-source/tokens.js';
import { DEFAULT_HEALTH_KEY, TypeOrmAdapterPort } from '../ports/typeorm-adapter.port.js';
import { assertMutableChanges, entitiesFrom, entityFrom } from '../ports/typeorm.types.js';
import type {
  EntityChanges,
  EntityClass,
  EntityShape,
  EntityValues,
  GetOptions,
  HealthResult,
  TypeOrmSearchOptions,
} from '../ports/typeorm.types.js';

type Row = Record<string, unknown>;
type Table = Map<string, Row>;
type Snapshot = Map<unknown, Table>;

function clone<T extends object>(source: T): T {
  return Object.assign(Object.create(Object.getPrototypeOf(source) as object) as T, source);
}

function deepCopy(tables: Snapshot): Snapshot {
  const copy: Snapshot = new Map();
  for (const [entity, table] of tables) {
    copy.set(entity, new Map([...table].map(([uuid, row]) => [uuid, clone(row)])));
  }
  return copy;
}

@Injectable()
export class InMemoryTypeOrmAdapter extends TypeOrmAdapterPort {
  private tables: Snapshot = new Map();
  private readonly uniques = new Map<unknown, string[][]>();
  private healthy = true;
  private executor: ((sql: string, parameters: readonly unknown[]) => unknown) | undefined;

  explain(sql: string, parameters: readonly unknown[] = []): Promise<unknown> {
    return this.execute(`EXPLAIN (FORMAT JSON) ${sql}`, parameters);
  }

  stubExecute(executor: (sql: string, parameters: readonly unknown[]) => unknown): this {
    this.executor = executor;
    return this;
  }

  async execute<T = unknown>(sql: string, parameters: readonly unknown[] = []): Promise<T> {
    if (this.executor === undefined) {
      throw new DatabaseQueryError(undefined, {
        message: 'The in-memory adapter runs no SQL; register an answer with stubExecute()',
      });
    }
    return (await this.executor(sql, parameters)) as T;
  }

  async scalars<T = unknown>(sql: string, parameters: readonly unknown[] = []): Promise<T[]> {
    const rows = await this.execute<Record<string, T>[]>(sql, parameters);
    return rows.map((row) => Object.values(row)[0] as T);
  }

  registerUnique<T>(entity: EntityClass<T>, fields: readonly string[]): this {
    this.uniques.set(entity, [...(this.uniques.get(entity) ?? []), [...fields]]);
    return this;
  }

  setHealthy(healthy: boolean): void {
    this.healthy = healthy;
  }

  takeSnapshot(): Snapshot {
    return deepCopy(this.tables);
  }

  rollbackTo(snapshot: Snapshot): void {
    this.tables = deepCopy(snapshot);
  }

  clear(): void {
    this.tables = new Map();
  }

  private table(entity: unknown): Table {
    let table = this.tables.get(entity);
    if (table === undefined) {
      table = new Map();
      this.tables.set(entity, table);
    }
    return table;
  }

  private insert<T extends EntityShape>(entity: T): T {
    const ctor = entity.constructor;
    const table = this.table(ctor);
    const row = entity as unknown as Row;
    row['uuid'] ??= randomUUID();
    const uuid = row['uuid'] as string;
    if (table.has(uuid)) throw new DatabaseConstraintError({ fields: ['uuid'] });
    for (const fields of this.uniques.get(ctor) ?? []) {
      const clash = [...table.values()].some((other) => fields.every((field) => other[field] === row[field]));
      if (clash) throw new DatabaseConstraintError({ fields });
    }
    const now = new Date();
    row['createdAt'] ??= now;
    if (entity instanceof UpdatableEntity) row['updatedAt'] ??= now;
    if (entity instanceof DeletableEntity) row['deletedAt'] ??= null;
    table.set(uuid, clone(row));
    return entity;
  }

  create<T extends EntityShape>(entity: T): Promise<T>;
  create<T extends EntityShape>(entity: EntityClass<T>, values: EntityValues<T>): Promise<T>;
  async create<T extends EntityShape>(entity: T | EntityClass<T>, values?: EntityValues<T>): Promise<T> {
    return this.insert(entityFrom(entity, values));
  }

  bulkCreate<T extends EntityShape>(entities: readonly T[]): Promise<T[]>;
  bulkCreate<T extends EntityShape>(entity: EntityClass<T>, values: readonly EntityValues<T>[]): Promise<T[]>;
  async bulkCreate<T extends EntityShape>(entities: readonly T[] | EntityClass<T>, values?: readonly EntityValues<T>[]): Promise<T[]> {
    const before = this.takeSnapshot();
    try {
      return entitiesFrom(entities, values).map((entity) => this.insert(entity));
    } catch (error) {
      this.rollbackTo(before);
      throw error;
    }
  }

  async getByUuid<T extends EntityShape>(entity: EntityClass<T>, uuid: string, options: GetOptions = {}): Promise<T | null> {
    const row = this.table(entity).get(uuid);
    if (row === undefined) return null;
    if (row['deletedAt'] != null && options.withDeleted !== true) return null;
    return clone(row) as unknown as T;
  }

  async search<T extends EntityShape>(
    entity: EntityClass<T>,
    query: SearchQuery = {},
    options: TypeOrmSearchOptions = {},
  ): Promise<SearchResult<T>> {
    let rows = [...this.table(entity).values()];
    if (options.withDeleted !== true) rows = rows.filter((row) => row['deletedAt'] == null);
    const result = searchInMemory(rows, query);
    return { ...result, items: result.items.map((row) => clone(row) as unknown as T) };
  }

  async update<T extends EntityShape>(entity: EntityClass<T>, uuid: string, changes: EntityChanges<T>): Promise<T | null> {
    assertMutableChanges(changes);
    const row = this.table(entity).get(uuid);
    if (row === undefined || row['deletedAt'] != null) return null;
    Object.assign(row, changes);
    if ('updatedAt' in row) row['updatedAt'] = new Date();
    return clone(row) as unknown as T;
  }

  async delete<T extends EntityShape>(entity: EntityClass<T>, uuid: string): Promise<boolean> {
    return this.table(entity).delete(uuid);
  }

  async bulkDelete<T extends EntityShape>(entity: EntityClass<T>, uuids: readonly string[]): Promise<number> {
    return uuids.filter((uuid) => this.table(entity).delete(uuid)).length;
  }

  async softDelete<T extends EntityShape>(entity: EntityClass<T>, uuid: string): Promise<boolean> {
    const row = this.table(entity).get(uuid);
    if (row === undefined || row['deletedAt'] != null) return false;
    row['deletedAt'] = new Date();
    return true;
  }

  async restore<T extends EntityShape>(entity: EntityClass<T>, uuid: string): Promise<boolean> {
    const row = this.table(entity).get(uuid);
    if (row === undefined || row['deletedAt'] == null) return false;
    row['deletedAt'] = null;
    return true;
  }

  async check(key: string = DEFAULT_HEALTH_KEY): Promise<HealthResult> {
    return this.healthy
      ? { [key]: { status: 'up', latencyMs: 0 } }
      : { [key]: { status: 'down', code: 'DATABASE_UNAVAILABLE', message: 'Database is unreachable' } };
  }
}

@Injectable()
export class InMemoryTransactionRunner extends ScopedTransactionRunner {
  constructor(private readonly adapter: InMemoryTypeOrmAdapter) {
    super();
  }

  protected override async execute<T>(work: () => Promise<T>, request: TransactionRequest): Promise<T> {
    const { propagation, opensTransaction } = request;
    if (propagation === 'mandatory' && !this.isActive()) {
      throw new Error('No existing unit of work for mandatory propagation');
    }
    if (propagation === 'never' && this.isActive()) {
      throw new Error('Existing unit of work found for never propagation');
    }
    if (!opensTransaction && propagation !== 'nested') return work();
    const snapshot = this.adapter.takeSnapshot();
    try {
      return await work();
    } catch (error) {
      this.adapter.rollbackTo(snapshot);
      throw error;
    }
  }
}

function defaultProviders(database: DatabaseType): Provider[] {
  return [
    InMemoryTypeOrmAdapter,
    InMemoryTransactionRunner,
    { provide: TypeOrmAdapterPort, useExisting: InMemoryTypeOrmAdapter },
    { provide: TransactionRunner, useExisting: InMemoryTransactionRunner },
    { provide: getTransactionRunnerToken(database), useExisting: InMemoryTransactionRunner },
  ];
}

function namedProviders(name: string): Provider[] {
  const adapterToken = getTypeOrmAdapterToken(name);
  return [
    { provide: adapterToken, useFactory: () => new InMemoryTypeOrmAdapter() },
    {
      provide: getTransactionRunnerToken(name),
      useFactory: (adapter: InMemoryTypeOrmAdapter) => new InMemoryTransactionRunner(adapter),
      inject: [adapterToken],
    },
  ];
}

@Module({})
export class InMemoryTypeOrmModule {
  static forRoot(name?: string, database: DatabaseType = 'postgres'): DynamicModule {
    const named = !isDefaultDatabase(name);
    return {
      module: InMemoryTypeOrmModule,
      global: true,
      providers: named ? namedProviders(name as string) : defaultProviders(database),
      exports: named
        ? [getTypeOrmAdapterToken(name), getTransactionRunnerToken(name)]
        : [InMemoryTypeOrmAdapter, TypeOrmAdapterPort, TransactionRunner, getTransactionRunnerToken(database)],
    };
  }
}
