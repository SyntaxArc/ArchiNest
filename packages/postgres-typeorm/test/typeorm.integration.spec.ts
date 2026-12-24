import 'reflect-metadata';
import { Injectable, Module } from '@nestjs/common';
import type { INestApplicationContext } from '@nestjs/common';
import {
  Transactional,
  TransactionRunner,
  DatabaseConstraintError,
  DatabaseIntegrityError,
  FilterOperationType,
  InvalidArgumentError,
  OutOfRangeError,
  SortOrderType,
  DatabaseQueryError,
  DatabaseTransactionError,
  PostgresConfigSection,
  PostgresTransactional,
} from '@archinest/core';
import { NestFactory } from '@nestjs/core';
import { Column, DataSource, Entity, ManyToOne } from 'typeorm';
import type { MigrationInterface, QueryRunner } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  TypeOrmAdapter,
  TypeOrmAdapterPort,
  TypeOrmDeletableEntity,
  TypeOrmModule,
  TypeOrmService,
  TypeOrmUpdatableEntity,
  createCliDataSource,
  hasPendingMigrations,
  revertLastMigration,
  runMigrations,
} from '../src/index.js';
import { postgresDatabase } from '../../../test-support/index.js';

const database = await postgresDatabase();
const databaseUrl = database?.value;

afterAll(async () => {
  await database?.stop();
});
const SCHEMA = 'archinest_typeorm_it';

@Entity('accounts', { schema: SCHEMA })
class Account extends TypeOrmDeletableEntity {
  @Column({ unique: true })
  email!: string;

  @Column({ type: 'int', default: 0 })
  rank!: number;
}

@Entity('posts', { schema: SCHEMA })
class Post extends TypeOrmUpdatableEntity {
  @Column()
  title!: string;

  @Column({ type: 'int', default: 1 })
  stars!: number;

  @ManyToOne(() => Account, { nullable: true, onDelete: 'RESTRICT' })
  author!: Account | null;
}

function connection(): PostgresConfigSection {
  const url = new URL(databaseUrl as string);
  const section = Object.assign(new PostgresConfigSection(), {
    HOST: url.hostname,
    PORT: Number(url.port),
    USERNAME: decodeURIComponent(url.username),
    PASSWORD: decodeURIComponent(url.password),
    DATABASE: url.pathname.slice(1),
    SCHEMA,
    STATEMENT_TIMEOUT_MS: 15000,
    APPLICATION_NAME: 'archinest-typeorm-it',
  });
  section.POOL.SIZE = 5;
  return section;
}

describe.skipIf(databaseUrl === undefined)('TypeOrmModule against a real database', () => {
  let app: INestApplicationContext;
  let dataSource: DataSource;
  let accounts: AccountLogic;
  let adapter: TypeOrmAdapter;

  @Injectable()
  class AccountRepository {
    constructor(private readonly db: TypeOrmAdapter) {}

    add(email: string, rank = 0): Promise<Account> {
      return this.db.create(Object.assign(new Account(), { email, rank }));
    }

    rawAdd(email: string): Promise<Account> {
      return this.db.repository(Account).save(Object.assign(new Account(), { email }));
    }

    count(): Promise<number> {
      return this.db.repository(Account).count({ withDeleted: true });
    }
  }

  @Injectable()
  class AccountLogic {
    constructor(
      private readonly repository: AccountRepository,
      private readonly db: TypeOrmAdapter,
    ) {}

    @Transactional()
    async addNested(email: string): Promise<boolean> {
      await this.repository.add(email);
      return this.db.isInTransaction;
    }

    @Transactional()
    async addTwo(fail: boolean): Promise<boolean> {
      await this.repository.add('a@x.io');
      const outer = this.db.isInTransaction;
      await this.addNested('b@x.io');
      if (fail) throw new Error('boom');
      return outer;
    }

    @Transactional({ propagation: 'requires-new' })
    async addIndependent(email: string): Promise<void> {
      await this.repository.add(email);
    }

    @Transactional()
    async outerWithIndependent(): Promise<void> {
      await this.repository.add('outer@x.io');
      await this.addIndependent('independent@x.io');
      throw new Error('outer failed');
    }

    @Transactional({ propagation: 'nested' })
    async addSavepoint(email: string): Promise<void> {
      await this.repository.add(email);
      throw new Error('savepoint failed');
    }

    @Transactional()
    async outerWithSavepoint(): Promise<void> {
      await this.repository.add('kept@x.io');
      await this.addSavepoint('discarded@x.io').catch(() => undefined);
    }

    @Transactional({ propagation: 'mandatory' })
    async needsTransaction(): Promise<void> {
      await this.repository.add('never@x.io');
    }

    @Transactional({ propagation: 'never' })
    async forbidsTransaction(): Promise<void> {
      await this.repository.add('forbidden@x.io');
    }

    @Transactional()
    async callForbidden(): Promise<void> {
      await this.forbidsTransaction();
    }

    @Transactional()
    async duplicate(): Promise<void> {
      await this.repository.add('dup@x.io');
      await this.repository.add('dup@x.io');
    }

    @Transactional()
    async duplicateThroughRepository(): Promise<void> {
      await this.repository.rawAdd('raw@x.io');
      await this.repository.rawAdd('raw@x.io');
    }

    @Transactional()
    async transactionIds(): Promise<string[]> {
      return [await this.currentTransaction(), await this.innerTransaction()];
    }

    @Transactional()
    async transactionIdsWithIndependent(): Promise<string[]> {
      return [await this.currentTransaction(), await this.independentTransaction()];
    }

    @Transactional()
    async innerTransaction(): Promise<string> {
      return this.currentTransaction();
    }

    @Transactional({ propagation: 'requires-new' })
    async independentTransaction(): Promise<string> {
      return this.currentTransaction();
    }

    private async currentTransaction(): Promise<string> {
      const rows = await this.db.execute<{ id: string }[]>('SELECT pg_current_xact_id()::text AS id');
      return rows[0]?.id as string;
    }

    @PostgresTransactional()
    async swallowNestedFailure(): Promise<void> {
      await this.repository.add('outer@x.io');
      await this.addTwo(true).catch(() => undefined);
    }

    @PostgresTransactional()
    async isolationLevels(): Promise<string> {
      const rows = await this.db.execute<{ level: string }[]>("SELECT current_setting('transaction_isolation') AS level");
      return rows[0]?.level as string;
    }

    @PostgresTransactional({ isolationLevel: 'SERIALIZABLE' })
    async serializable(): Promise<string> {
      return this.isolationLevels();
    }

    @PostgresTransactional()
    async raiseIsolationInside(): Promise<string> {
      return this.serializable();
    }

    @Transactional()
    async insideOutside(): Promise<boolean[]> {
      const inside = this.db.isInTransaction;
      return [inside];
    }
  }

  @Module({ providers: [AccountRepository, AccountLogic] })
  class LogicModule {}

  beforeAll(async () => {
    const bootstrap = new DataSource({ type: 'postgres', url: databaseUrl as string });
    await bootstrap.initialize();
    await bootstrap.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
    await bootstrap.query(`CREATE SCHEMA "${SCHEMA}"`);
    await bootstrap.destroy();

    @Module({
      imports: [
        TypeOrmModule.forRootAsync({
          useFactory: () => ({
            config: Object.assign(connection(), { SYNCHRONIZE: true, COUNT_THRESHOLD: 20 }),
            entities: [Account, Post],
          }),
        }),
        LogicModule,
      ],
    })
    class TestAppModule {}

    app = await NestFactory.createApplicationContext(TestAppModule, { logger: false, abortOnError: false });
    accounts = app.get(AccountLogic);
    adapter = app.get(TypeOrmAdapter);
    dataSource = app.get(DataSource);
  });

  beforeEach(async () => {
    await dataSource.query(`TRUNCATE TABLE "${SCHEMA}"."posts", "${SCHEMA}"."accounts" CASCADE`);
  });

  afterAll(async () => {
    await dataSource?.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
    await app?.close();
  });

  const count = (): Promise<number> => dataSource.getRepository(Account).count({ withDeleted: true });

  describe('wiring', () => {
    it('exposes the data source, service, adapter, port and runner', () => {
      expect(dataSource.isInitialized).toBe(true);
      expect(app.get(TypeOrmService).dataSource).toBe(dataSource);
      expect(app.get(TypeOrmAdapterPort)).toBe(adapter);
      expect(app.get(TransactionRunner)).toBeDefined();
      expect(adapter.dataSource).toBe(dataSource);
    });

    it('applies the section settings to the connection', async () => {
      const rows = await adapter.execute<{ application_name: string; statement_timeout: string }[]>(
        "SELECT current_setting('application_name') AS application_name, current_setting('statement_timeout') AS statement_timeout",
      );

      expect(rows[0]).toEqual({ application_name: 'archinest-typeorm-it', statement_timeout: '15s' });
    });

    it('reports no active transaction outside a decorated method', () => {
      expect(adapter.isInTransaction).toBe(false);
    });

    it('opens a transaction without an http request context', async () => {
      expect(await accounts.insideOutside()).toEqual([true]);
    });
  });

  describe('@Transactional()', () => {
    it('commits a nested unit of work as one transaction', async () => {
      expect(await accounts.addTwo(false)).toBe(true);
      expect(await count()).toBe(2);
    });

    it('reuses the same database transaction for the nested call', async () => {
      const [outer, inner] = await accounts.transactionIds();

      expect(outer).toBe(inner);
    });

    it('uses a different database transaction for requires-new', async () => {
      const [outer, independent] = await accounts.transactionIdsWithIndependent();

      expect(outer).not.toBe(independent);
    });

    it('rolls back both writes when the outer method fails', async () => {
      await expect(accounts.addTwo(true)).rejects.toThrow('boom');
      expect(await count()).toBe(0);
    });

    it('keeps an independent inner transaction when the outer one rolls back (requires-new)', async () => {
      await expect(accounts.outerWithIndependent()).rejects.toThrow('outer failed');

      const emails = (await dataSource.getRepository(Account).find()).map((row) => row.email);
      expect(emails).toEqual(['independent@x.io']);
    });

    it('rolls back only the savepoint of a nested call', async () => {
      await accounts.outerWithSavepoint();

      const emails = (await dataSource.getRepository(Account).find()).map((row) => row.email);
      expect(emails).toEqual(['kept@x.io']);
    });

    it('enforces mandatory and never propagation', async () => {
      await expect(accounts.needsTransaction()).rejects.toThrow();
      await expect(accounts.callForbidden()).rejects.toThrow();
      expect(await count()).toBe(0);
    });

    it('rolls everything back when a caught nested call failed', async () => {
      await expect(accounts.swallowNestedFailure()).rejects.toThrow('boom');
      expect(await count()).toBe(0);
    });

    it('runs at REPEATABLE READ unless another level is asked for', async () => {
      expect(await accounts.isolationLevels()).toBe('repeatable read');
      expect(await accounts.serializable()).toBe('serializable');
      await expect(accounts.raiseIsolationInside()).rejects.toBeInstanceOf(DatabaseTransactionError);
    });

    it('maps a unique violation inside a unit of work and rolls back', async () => {
      const failure = await accounts.duplicate().catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(DatabaseConstraintError);
      expect((failure as DatabaseConstraintError).details).toMatchObject({ fields: ['email'], table: 'accounts' });
      expect(await count()).toBe(0);
    });

    it('maps driver errors from raw repository use through the runner', async () => {
      const failure = await accounts.duplicateThroughRepository().catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(DatabaseConstraintError);
      expect((failure as DatabaseConstraintError).cause).toBeDefined();
    });
  });

  describe('adapter CRUD', () => {
    it('fills generated columns on create', async () => {
      const created = await adapter.create(Object.assign(new Account(), { email: 'c@x.io' }));

      expect(created.uuid).toMatch(/^[0-9a-f-]{36}$/);
      expect(created.createdAt).toBeInstanceOf(Date);
      expect(created.updatedAt).toBeInstanceOf(Date);
      expect(created.deletedAt).toBeNull();
      expect(created.isDeleted).toBe(false);
    });

    it('bulk creates and reads back by uuid', async () => {
      const created = await adapter.bulkCreate(
        ['1', '2', '3'].map((n) => Object.assign(new Account(), { email: `${n}@x.io` })),
      );

      expect(created.map((row) => row.uuid)).toHaveLength(3);
      const found = await adapter.getByUuid(Account, created[1]?.uuid as string);
      expect(found).toBeInstanceOf(Account);
      expect(found?.email).toBe('2@x.io');
      expect(await adapter.bulkCreate([])).toEqual([]);
    });

    it('returns null for an unknown uuid', async () => {
      expect(await adapter.getByUuid(Account, '00000000-0000-4000-8000-000000000000')).toBeNull();
    });

    it('updates a row and moves updatedAt', async () => {
      const created = await adapter.create(Object.assign(new Account(), { email: 'u@x.io' }));
      await new Promise((resolve) => setTimeout(resolve, 15));

      const updated = await adapter.update(Account, created.uuid, { rank: 9 });

      expect(updated?.rank).toBe(9);
      expect(updated?.updatedAt.getTime()).toBeGreaterThan(created.updatedAt.getTime());
      expect(await adapter.update(Account, '00000000-0000-4000-8000-000000000000', { rank: 1 })).toBeNull();
    });

    it('rejects changes to immutable fields before touching the row', async () => {
      const created = await adapter.create(Object.assign(new Account(), { email: 'im@x.io', rank: 3 }));

      for (const field of ['uuid', 'createdAt', 'updatedAt', 'deletedAt']) {
        const error = await adapter.update(Account, created.uuid, { [field]: null } as never).catch((caught: unknown) => caught);
        expect(error).toBeInstanceOf(InvalidArgumentError);
        expect((error as InvalidArgumentError).message).toBe(`${field} cannot be changed`);
      }
      await expect(adapter.update(Account, '00000000-0000-4000-8000-000000000000', { uuid: 'x' } as never)).rejects.toBeInstanceOf(
        InvalidArgumentError,
      );
      expect((await adapter.getByUuid(Account, created.uuid))?.rank).toBe(3);
    });

    it('soft deletes, hides, finds with deleted, and restores', async () => {
      const created = await adapter.create(Object.assign(new Account(), { email: 's@x.io' }));

      expect(await adapter.softDelete(Account, created.uuid)).toBe(true);
      expect(await adapter.softDelete(Account, created.uuid)).toBe(false);
      expect(await adapter.getByUuid(Account, created.uuid)).toBeNull();
      const hidden = await adapter.getByUuid(Account, created.uuid, { withDeleted: true });
      expect(hidden?.isDeleted).toBe(true);
      expect((await adapter.search(Account)).totalCount).toBe(0);
      expect((await adapter.search(Account, {}, { withDeleted: true })).totalCount).toBe(1);

      expect(await adapter.restore(Account, created.uuid)).toBe(true);
      expect((await adapter.getByUuid(Account, created.uuid))?.isDeleted).toBe(false);
    });

    it('hard deletes one and many', async () => {
      const rows = await adapter.bulkCreate(['a', 'b', 'c'].map((n) => Object.assign(new Account(), { email: `${n}@x.io` })));

      expect(await adapter.delete(Account, rows[0]?.uuid as string)).toBe(true);
      expect(await adapter.delete(Account, rows[0]?.uuid as string)).toBe(false);
      expect(await adapter.bulkDelete(Account, [rows[1]?.uuid as string, rows[2]?.uuid as string])).toBe(2);
      expect(await adapter.bulkDelete(Account, [])).toBe(0);
      expect(await count()).toBe(0);
    });

    it('maps constraint failures to domain errors', async () => {
      await adapter.create(Object.assign(new Account(), { email: 'dup@x.io' }));
      const duplicate = await adapter
        .create(Object.assign(new Account(), { email: 'dup@x.io' }))
        .catch((error: unknown) => error);
      const author = await adapter.create(Object.assign(new Account(), { email: 'author@x.io' }));
      await adapter.create(Object.assign(new Post(), { title: 't', author }));
      const referenced = await adapter.delete(Account, author.uuid).catch((error: unknown) => error);
      const missing = await adapter
        .create(Object.assign(new Account(), { email: null }))
        .catch((error: unknown) => error);
      const malformed = await adapter.getByUuid(Account, 'not-a-uuid').catch((error: unknown) => error);

      expect(duplicate).toBeInstanceOf(DatabaseConstraintError);
      expect(referenced).toBeInstanceOf(DatabaseConstraintError);
      expect(missing).toBeInstanceOf(DatabaseIntegrityError);
      expect(malformed).toBeInstanceOf(DatabaseQueryError);
    });

    it('runs raw sql with parameters', async () => {
      await adapter.create(Object.assign(new Account(), { email: 'raw@x.io', rank: 5 }));

      const rows = await adapter.execute<{ rank: number }[]>(
        `SELECT rank FROM "${SCHEMA}"."accounts" WHERE email = $1`,
        ['raw@x.io'],
      );

      expect(rows).toEqual([{ rank: 5 }]);
      await expect(adapter.execute('SELECT * FROM missing_table')).rejects.toMatchObject({ code: 'DATABASE_QUERY_ERROR' });
    });
  });

  describe('search', () => {
    beforeEach(async () => {
      await adapter.bulkCreate(
        Array.from({ length: 45 }, (_, index) =>
          Object.assign(new Account(), { email: `user${String(index).padStart(2, '0')}@x.io`, rank: index }),
        ),
      );
      await adapter.execute(`ANALYZE "${SCHEMA}"."accounts"`);
    });

    it('filters, sorts and paginates with an exact total below the threshold', async () => {
      const result = await adapter.search(Account, {
        filters: [{ field: 'rank', operation: FilterOperationType.LessThan, value: 15 }],
        sort: [{ column: 'rank', order: SortOrderType.Descending }],
        pagination: { page: 2, pageSize: 5 },
      });

      expect(result.items.map((row) => row.rank)).toEqual([9, 8, 7, 6, 5]);
      expect(result).toMatchObject({ totalCount: 15, totalCountEstimated: false });
    });

    it('answers a short first page without counting', async () => {
      const result = await adapter.search(Account, {
        filters: [{ field: 'email', operation: FilterOperationType.StartsWith, value: 'user0' }],
        pagination: { page: 1, pageSize: 50 },
      });

      expect(result).toMatchObject({ totalCount: 10, totalCountEstimated: false });
    });

    it('supports text filters, lists and null checks', async () => {
      const contains = await adapter.search(Account, { filters: [{ field: 'email', operation: FilterOperationType.Contains, value: 'user4' }] });
      const listed = await adapter.search(Account, { filters: [{ field: 'rank', operation: FilterOperationType.InList, value: [1, 2, 99] }] });
      const notDeleted = await adapter.search(Account, { filters: [{ field: 'deletedAt', operation: FilterOperationType.IsNull }] });
      const wildcard = await adapter.search(Account, { filters: [{ field: 'email', operation: FilterOperationType.Like, value: '%' }] });

      expect(contains.totalCount).toBe(5);
      expect(listed.totalCount).toBe(2);
      expect(notDeleted.totalCount).toBe(45);
      expect(wildcard.totalCount).toBe(0);
    });

    it('returns the planner estimate above the count threshold', async () => {
      const result = await adapter.search(Account, { pagination: { page: 1, pageSize: 10 } });

      expect(result.items).toHaveLength(10);
      expect(result.totalCountEstimated).toBe(true);
      expect(result.totalCount).toBeGreaterThan(20);
    });

    it('counts exactly when the threshold is raised for one call', async () => {
      const result = await adapter.search(Account, { pagination: { page: 1, pageSize: 10 } }, { countThreshold: 1000 });

      expect(result).toMatchObject({ totalCount: 45, totalCountEstimated: false });
    });

    it('searches an arbitrary query builder with a join', async () => {
      const author = await adapter.create(Object.assign(new Account(), { email: 'writer@x.io' }));
      await adapter.bulkCreate(
        ['x', 'y', 'z'].map((title) => Object.assign(new Post(), { title, author })),
      );
      const qb = adapter
        .createQueryBuilder(Post, 'p')
        .innerJoinAndSelect('p.author', 'a')
        .where('a.email = :email', { email: 'writer@x.io' });

      const result = await adapter.executeSearchQuery(
        qb,
        { sort: [{ column: 'title' }], pagination: { page: 1, pageSize: 2 } },
        { countThreshold: 100 },
      );

      expect(result.items.map((row) => row.title)).toEqual(['x', 'y']);
      expect(result.items[0]?.author?.email).toBe('writer@x.io');
      expect(result).toMatchObject({ totalCount: 3, totalCountEstimated: false });
    });

    it('rejects unknown fields and bad pages as invalid arguments', async () => {
      await expect(
        adapter.search(Account, { filters: [{ field: 'nope', operation: FilterOperationType.Equal, value: 1 }] }),
      ).rejects.toBeInstanceOf(InvalidArgumentError);
      await expect(adapter.search(Account, { pagination: { page: 0, pageSize: 10 } })).rejects.toBeInstanceOf(
        InvalidArgumentError,
      );
      await expect(adapter.search(Account, { pagination: { page: 101, pageSize: 100 } })).rejects.toBeInstanceOf(
        OutOfRangeError,
      );
    });
  });

  describe('health check', () => {
    it('reports up with latency', async () => {
      const result = await adapter.check();

      expect(result['database']?.status).toBe('up');
      expect(result['database']?.latencyMs).toBeGreaterThanOrEqual(0);
      expect(Object.keys(await adapter.check('postgres'))).toEqual(['postgres']);
    });

    it('reports down without throwing once the connection is gone', async () => {
      const closing = new DataSource({ type: 'postgres', url: databaseUrl as string });
      await closing.initialize();
      const broken = new TypeOrmAdapter({} as never, new TypeOrmService(closing));
      expect((await broken.check('db'))['db']?.status).toBe('up');
      await closing.destroy();

      const result = await broken.check('db', 1000);

      expect(result['db']).toMatchObject({ status: 'down', code: 'DATABASE_UNAVAILABLE', message: 'Database is unreachable' });
    });
  });

  describe('migrations', () => {
    class CreateWidgets1700000000000 implements MigrationInterface {
      async up(runner: QueryRunner): Promise<void> {
        await runner.query(`CREATE TABLE "${SCHEMA}"."widgets" ("id" serial PRIMARY KEY)`);
      }

      async down(runner: QueryRunner): Promise<void> {
        await runner.query(`DROP TABLE "${SCHEMA}"."widgets"`);
      }
    }

    it('runs, reports and reverts migrations through a cli data source', async () => {
      const cli = createCliDataSource({
        config: Object.assign(connection(), { SYNCHRONIZE: true, MIGRATIONS_RUN: true }),
        migrations: [CreateWidgets1700000000000],
        overrides: { migrationsTableName: 'archinest_it_migrations' },
      });

      expect(cli.options.synchronize).toBe(false);
      expect(cli.options.migrationsRun).toBe(false);
      expect(await hasPendingMigrations(cli)).toBe(true);
      expect(await runMigrations(cli)).toEqual(['CreateWidgets1700000000000']);
      expect(cli.isInitialized).toBe(false);
      expect(await hasPendingMigrations(cli)).toBe(false);
      expect(await runMigrations(cli)).toEqual([]);
      expect(await adapter.execute(`SELECT to_regclass('${SCHEMA}.widgets')::text AS name`)).toEqual([{ name: `${SCHEMA}.widgets` }]);
      await revertLastMigration(cli);
      expect(await adapter.execute(`SELECT to_regclass('${SCHEMA}.widgets')::text AS name`)).toEqual([{ name: null }]);
    });
  });

  describe('other driver options', () => {
    it('accepts raw data source options through forRoot', async () => {
      @Module({
        imports: [
          TypeOrmModule.forRoot({
            dataSource: {
              type: 'postgres',
              url: databaseUrl as string,
              schema: SCHEMA,
              entities: [Account, Post],
              extra: { max: 2 },
            },
            countThreshold: 5,
          }),
        ],
      })
      class RawModule {}

      const raw = await NestFactory.createApplicationContext(RawModule, { logger: false, abortOnError: false });
      try {
        const rawAdapter = raw.get(TypeOrmAdapter);
        expect((await rawAdapter.search(Account)).totalCount).toBe(0);
        expect(raw.get(TypeOrmService).settings.countThreshold).toBe(5);
      } finally {
        await raw.close();
      }
    });
  });
});
