import { DatabaseTimeoutError } from '@archinest/core';
import type { SearchQuery, SearchResult } from '@archinest/core';
import { Injectable } from '@nestjs/common';
import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import type { DataSource, EntityManager, ObjectLiteral, QueryRunner, Repository, SelectQueryBuilder } from 'typeorm';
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
import { executeSearch } from '../search/query-builder.js';
import { insertAll, insertWithoutReadBack, updateWithoutReadBack } from './typeorm-writes.js';
import { mapTypeOrmError } from './typeorm-error.mapper.js';
import { TypeOrmService } from './typeorm.service.js';

const DEFAULT_HEALTH_TIMEOUT_MS = 3000;

function firstColumn<T>(rows: unknown): T[] {
  if (!Array.isArray(rows)) return [];
  return rows.map((row: unknown) => Object.values(row as Record<string, unknown>)[0] as T);
}

@Injectable()
export class TypeOrmAdapter extends TypeOrmAdapterPort {
  constructor(
    private readonly transactionHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly service: TypeOrmService,
  ) {
    super();
  }

  get dataSource(): DataSource {
    return this.service.dataSource;
  }

  get manager(): EntityManager {
    return this.transactionHost.tx;
  }

  get isInTransaction(): boolean {
    return this.transactionHost.isTransactionActive();
  }

  private get writeOnly(): boolean {
    return this.service.settings.dialect === 'starrocks';
  }

  repository<T extends ObjectLiteral>(entity: EntityClass<T>): Repository<T> {
    return this.manager.getRepository(entity);
  }

  createQueryBuilder<T extends ObjectLiteral>(entity: EntityClass<T>, alias: string): SelectQueryBuilder<T> {
    return this.repository(entity).createQueryBuilder(alias);
  }

  async guard<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      throw mapTypeOrmError(error, this.dataSource.options.type);
    }
  }

  execute<T = unknown>(sql: string, parameters: readonly unknown[] = []): Promise<T> {
    return this.guard(() => this.manager.query(sql, [...parameters]) as Promise<T>);
  }

  async scalars<T = unknown>(sql: string, parameters: readonly unknown[] = []): Promise<T[]> {
    const rows = await this.execute<unknown>(sql, parameters);
    return firstColumn<T>(rows);
  }

  async explain(sql: string, parameters: readonly unknown[] = []): Promise<unknown> {
    const type = this.dataSource.options.type;
    if (type === 'better-sqlite3') return this.execute(`EXPLAIN QUERY PLAN ${sql}`, parameters);
    const postgres = type === 'postgres';
    const rows = await this.execute<Record<string, unknown>[]>(
      `${postgres ? 'EXPLAIN (FORMAT JSON)' : 'EXPLAIN FORMAT=JSON'} ${sql}`,
      parameters,
    );
    const plan = rows[0]?.[postgres ? 'QUERY PLAN' : 'EXPLAIN'];
    return typeof plan === 'string' ? (JSON.parse(plan) as unknown) : plan;
  }

  create<T extends EntityShape>(entity: T): Promise<T>;
  create<T extends EntityShape>(entity: EntityClass<T>, values: EntityValues<T>): Promise<T>;
  async create<T extends EntityShape>(entity: T | EntityClass<T>, values?: EntityValues<T>): Promise<T> {
    const row = entityFrom(entity, values);
    return this.guard(async () => {
      const target = row.constructor as EntityClass<T>;
      if (this.writeOnly) await insertWithoutReadBack(this.manager, target, [row]);
      else await this.manager.insert(target, row as never);
      return row;
    });
  }

  bulkCreate<T extends EntityShape>(entities: readonly T[]): Promise<T[]>;
  bulkCreate<T extends EntityShape>(entity: EntityClass<T>, values: readonly EntityValues<T>[]): Promise<T[]>;
  async bulkCreate<T extends EntityShape>(entities: readonly T[] | EntityClass<T>, values?: readonly EntityValues<T>[]): Promise<T[]> {
    const rows = entitiesFrom(entities, values);
    const first = rows[0];
    if (first === undefined) return [];
    return this.guard(async () => {
      const insert = this.writeOnly ? insertWithoutReadBack : insertAll;
      await insert(this.manager, first.constructor as EntityClass<T>, rows);
      return rows;
    });
  }

  getByUuid<T extends EntityShape>(entity: EntityClass<T>, uuid: string, options: GetOptions = {}): Promise<T | null> {
    return this.guard(() =>
      this.repository(entity as EntityClass<ObjectLiteral>).findOne({
        where: { uuid },
        withDeleted: options.withDeleted === true,
      }) as Promise<T | null>,
    );
  }

  search<T extends EntityShape>(
    entity: EntityClass<T>,
    query: SearchQuery = {},
    options: TypeOrmSearchOptions = {},
  ): Promise<SearchResult<T>> {
    return this.guard(() => executeSearch(this.createQueryBuilder(entity, 'e'), query, options, this.service.settings));
  }

  executeSearchQuery<T extends ObjectLiteral>(
    qb: SelectQueryBuilder<T>,
    query: SearchQuery = {},
    options: TypeOrmSearchOptions = {},
  ): Promise<SearchResult<T>> {
    return this.guard(() => executeSearch(qb, query, options, this.service.settings));
  }

  async update<T extends EntityShape>(entity: EntityClass<T>, uuid: string, changes: EntityChanges<T>): Promise<T | null> {
    assertMutableChanges(changes);
    return this.guard(async () => {
      if (this.writeOnly) {
        const target = entity as EntityClass<ObjectLiteral>;
        return (await updateWithoutReadBack(this.manager, target, uuid, changes as ObjectLiteral)) as T | null;
      }
      const repository = this.repository(entity as EntityClass<ObjectLiteral>);
      const current = await repository.findOneBy({ uuid });
      if (current === null) return null;
      return (await repository.save(repository.merge(current, changes as never))) as T;
    });
  }

  delete<T extends EntityShape>(entity: EntityClass<T>, uuid: string): Promise<boolean> {
    return this.guard(async () => {
      const result = await this.repository(entity as EntityClass<ObjectLiteral>).delete({ uuid });
      return (result.affected ?? 0) > 0;
    });
  }

  bulkDelete<T extends EntityShape>(entity: EntityClass<T>, uuids: readonly string[]): Promise<number> {
    if (uuids.length === 0) return Promise.resolve(0);
    return this.guard(async () => {
      const result = await this.repository(entity as EntityClass<ObjectLiteral>).delete([...uuids]);
      return result.affected ?? 0;
    });
  }

  softDelete<T extends EntityShape>(entity: EntityClass<T>, uuid: string): Promise<boolean> {
    return this.guard(async () => {
      const result = await this.repository(entity as EntityClass<ObjectLiteral>).softDelete({ uuid });
      return (result.affected ?? 0) > 0;
    });
  }

  restore<T extends EntityShape>(entity: EntityClass<T>, uuid: string): Promise<boolean> {
    return this.guard(async () => {
      const result = await this.repository(entity as EntityClass<ObjectLiteral>).restore({ uuid });
      return (result.affected ?? 0) > 0;
    });
  }

  async check(key: string = DEFAULT_HEALTH_KEY, timeoutMs: number = DEFAULT_HEALTH_TIMEOUT_MS): Promise<HealthResult> {
    const started = Date.now();
    let timer: NodeJS.Timeout | undefined;
    let runner: QueryRunner | undefined;
    try {
      const probe = async (): Promise<void> => {
        runner = this.dataSource.createQueryRunner();
        await runner.query('SELECT 1');
      };
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('health check timed out')), timeoutMs);
      });
      await Promise.race([probe(), timeout]);
      return { [key]: { status: 'up', latencyMs: Date.now() - started } };
    } catch (error) {
      const timedOut =
        (error instanceof Error && error.message === 'health check timed out') ||
        mapTypeOrmError(error) instanceof DatabaseTimeoutError;
      return {
        [key]: {
          status: 'down',
          latencyMs: Date.now() - started,
          code: timedOut ? 'DATABASE_TIMEOUT' : 'DATABASE_UNAVAILABLE',
          message: timedOut ? 'Database did not answer in time' : 'Database is unreachable',
        },
      };
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      await runner?.release().catch(() => undefined);
    }
  }
}
