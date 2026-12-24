import 'reflect-metadata';
import { Injectable, Module } from '@nestjs/common';
import type { INestApplicationContext } from '@nestjs/common';
import {
  Transactional,
  TransactionRunner,
  DatabaseConstraintError,
  FilterOperationType,
  InvalidArgumentError,
  NotFoundError,
  OutOfRangeError,
  SortOrderType, DatabaseQueryError } from '@archinest/core';
import { NestFactory } from '@nestjs/core';
import { PrismaPg } from '@prisma/adapter-pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  PostgresAdapter,
  PostgresModule,
  PrismaClientRef,
  PrismaService,
  mapPrismaError,
  searchPrisma,
} from '../src/index.js';
import type { PrismaDelegateLike } from '../src/index.js';
import { prismaDatabase } from '../../../test-support/index.js';

const database = await prismaDatabase();
const databaseUrl = database?.value;

afterAll(async () => {
  await database?.stop();
});

interface ItemDelegate {
  create(args: { data: { name: string } }): Promise<unknown>;
  count(): Promise<number>;
  deleteMany(): Promise<unknown>;
}

interface AccountDelegate extends PrismaDelegateLike {
  create(args: { data: { email: string; rank: number; nickname?: string | null } }): Promise<{ uuid: string }>;
  createMany(args: { data: { email: string; rank: number; nickname?: string | null }[] }): Promise<unknown>;
  update(args: { where: { uuid: string }; data: { rank: number } }): Promise<unknown>;
  deleteMany(): Promise<unknown>;
}

interface PostDelegate {
  create(args: { data: { title: string; authorUuid: string } }): Promise<unknown>;
  deleteMany(): Promise<unknown>;
}

interface ItemClient {
  item: ItemDelegate;
  account: AccountDelegate;
  post: PostDelegate;
  $queryRawUnsafe(query: string): Promise<unknown>;
  $connect(): Promise<void>;
  $disconnect(): Promise<void>;
  $transaction: (fn: (client: any) => Promise<any>, options?: any) => any;
}

describe.skipIf(databaseUrl === undefined)('PostgresModule against a real database', () => {
  let app: INestApplicationContext;
  let items: ItemService;
  let prisma: ItemClient;

  @Injectable()
  class ItemRepository {
    constructor(private readonly postgres: PostgresAdapter<ItemClient>) {}

    create(name: string): Promise<unknown> {
      return (this.postgres.client as unknown as ItemClient).item.create({ data: { name } });
    }
  }

  @Injectable()
  class ItemService {
    constructor(private readonly repository: ItemRepository, private readonly postgres: PostgresAdapter) {}

    @Transactional()
    async addNested(name: string): Promise<boolean> {
      await this.repository.create(name);
      return this.postgres.isInTransaction;
    }

    @Transactional()
    async addTwo(fail: boolean): Promise<boolean> {
      await this.repository.create('a');
      const outer = this.postgres.isInTransaction;
      await this.addNested('b');
      if (fail) throw new Error('boom');
      return outer;
    }
  }

  @Module({ providers: [ItemRepository, ItemService] })
  class ItemModule {}

  beforeAll(async () => {
    const generated = '../test/fixtures/generated/client.js';
    const href = new URL(generated, import.meta.url).href;
    const { PrismaClient } = (await import(href)) as {
      PrismaClient: new (options: unknown) => ItemClient;
    };
    const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl as string }) });

    @Module({ imports: [PostgresModule.forRoot({ client }), ItemModule] })
    class TestAppModule {}

    app = await NestFactory.createApplicationContext(TestAppModule, { logger: false, abortOnError: false });
    items = app.get(ItemService);
    prisma = app.get(PrismaService).client as unknown as ItemClient;
  });

  beforeEach(async () => {
    await prisma.item.deleteMany();
    await prisma.post.deleteMany();
    await prisma.account.deleteMany();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('exposes the same client under the PrismaClientRef token', () => {
    expect(app.get(PrismaClientRef)).toBe(prisma);
  });

  it('commits a nested unit of work as one transaction', async () => {
    const outerWasInTransaction = await items.addTwo(false);

    expect(outerWasInTransaction).toBe(true);
    expect(await prisma.item.count()).toBe(2);
  });

  it('rolls back both writes when the outer method fails', async () => {
    await expect(items.addTwo(true)).rejects.toThrow('boom');

    expect(await prisma.item.count()).toBe(0);
  });

  it('reports no active transaction outside a decorated method', async () => {
    const postgres = app.get(PostgresAdapter);

    expect(postgres.isInTransaction).toBe(false);
  });

  describe('searchPrisma', () => {
    beforeEach(async () => {
      await prisma.account.createMany({
        data: Array.from({ length: 45 }, (_, index) => ({
          email: `user${String(index).padStart(2, '0')}@x.io`,
          rank: index,
          nickname: index % 3 === 0 ? null : `nick${index}`,
        })),
      });
    });

    it('filters, sorts and paginates with an exact total', async () => {
      const result = await searchPrisma<{ rank: number }>(prisma.account, {
        filters: [{ field: 'rank', operation: FilterOperationType.LessThan, value: 15 }],
        sort: [{ column: 'rank', order: SortOrderType.Descending }],
        pagination: { page: 2, pageSize: 5 },
      });

      expect(result.items.map((row) => row.rank)).toEqual([9, 8, 7, 6, 5]);
      expect(result).toMatchObject({ totalCount: 15, totalCountEstimated: false });
    });

    it('answers a short first page without a second query', async () => {
      const result = await searchPrisma(prisma.account, {
        filters: [{ field: 'email', operation: FilterOperationType.StartsWith, value: 'user0' }],
        pagination: { page: 1, pageSize: 50 },
      });

      expect(result).toMatchObject({ totalCount: 10, totalCountEstimated: false });
      expect(result.items).toHaveLength(10);
    });

    it('supports text filters, lists and null checks', async () => {
      const search = (filter: { field: string; operation: FilterOperationType; value?: unknown }) =>
        searchPrisma(prisma.account, { filters: [filter] });

      expect((await search({ field: 'email', operation: FilterOperationType.Contains, value: 'USER4' })).totalCount).toBe(5);
      expect((await search({ field: 'email', operation: FilterOperationType.ILike, value: 'USER4' })).totalCount).toBe(5);
      expect((await search({ field: 'email', operation: FilterOperationType.Like, value: 'USER4' })).totalCount).toBe(0);
      expect((await search({ field: 'email', operation: FilterOperationType.EndsWith, value: '44@x.io' })).totalCount).toBe(1);
      expect((await search({ field: 'rank', operation: FilterOperationType.InList, value: [1, 2, 99] })).totalCount).toBe(2);
      expect((await search({ field: 'rank', operation: FilterOperationType.NotInList, value: [1, 2, 99] })).totalCount).toBe(43);
      expect((await search({ field: 'rank', operation: FilterOperationType.NotEqual, value: 1 })).totalCount).toBe(44);
      expect((await search({ field: 'nickname', operation: FilterOperationType.IsNull })).totalCount).toBe(15);
      expect((await search({ field: 'nickname', operation: FilterOperationType.IsNotNull })).totalCount).toBe(30);
      expect((await search({ field: 'email', operation: FilterOperationType.Like, value: '%' })).totalCount).toBe(0);
      expect((await search({ field: 'email', operation: FilterOperationType.Contains, value: 'user_1' })).totalCount).toBe(0);
      expect((await search({ field: 'email', operation: FilterOperationType.StartsWith, value: 'user1' })).totalCount).toBe(10);
    });

    it('ANDs the caller where with the filters', async () => {
      const result = await searchPrisma(
        prisma.account,
        { filters: [{ field: 'rank', operation: FilterOperationType.GreaterThanOrEqual, value: 10 }] },
        { where: { nickname: null } },
      );

      expect(result.totalCount).toBe(11);
    });

    it('pages by the fallback sort column when one is given', async () => {
      await prisma.account.createMany({ data: ['c', 'a', 'b'].map((name, rank) => ({ email: `${name}@x.io`, rank })) });

      const page = await searchPrisma<{ email: string }>(
        prisma.account,
        { pagination: { page: 1, pageSize: 3 } },
        { fallbackSortColumn: 'email' },
      );

      expect(page.items.map((row) => row.email)).toEqual(['a@x.io', 'b@x.io', 'c@x.io']);
    });

    it('pages stably by uuid when no sort is given', async () => {
      const pages = await Promise.all(
        [1, 2, 3].map((page) => searchPrisma<{ uuid: string }>(prisma.account, { pagination: { page, pageSize: 10 } })),
      );
      const uuids = pages.flatMap((page) => page.items.map((row) => row.uuid));

      expect(new Set(uuids).size).toBe(30);
      expect(uuids).toEqual([...uuids].sort());
      expect(pages[0]).toMatchObject({ totalCount: 45, totalCountEstimated: false });
    });

    it('rejects unknown fields, bad pages and pages past the limit', async () => {
      await expect(
        searchPrisma(prisma.account, { filters: [{ field: 'nope', operation: FilterOperationType.Equal, value: 1 }] }),
      ).rejects.toBeInstanceOf(InvalidArgumentError);
      await expect(searchPrisma(prisma.account, { sort: [{ column: 'nope' }] })).rejects.toBeInstanceOf(InvalidArgumentError);
      await expect(searchPrisma(prisma.account, { pagination: { page: 0, pageSize: 10 } })).rejects.toBeInstanceOf(
        InvalidArgumentError,
      );
      await expect(searchPrisma(prisma.account, { pagination: { page: 101, pageSize: 100 } })).rejects.toBeInstanceOf(
        OutOfRangeError,
      );
    });
  });

  describe('mapPrismaError', () => {
    it('maps a unique violation to DatabaseConstraintError and keeps the cause', async () => {
      await prisma.account.create({ data: { email: 'a@x.io', rank: 1 } });
      const failure = await prisma.account.create({ data: { email: 'a@x.io', rank: 2 } }).catch((error: unknown) => error);

      const mapped = mapPrismaError(failure);

      expect(mapped).toBeInstanceOf(DatabaseConstraintError);
      expect(mapped.cause).toBe(failure);
      expect(mapped.details).toEqual({ modelName: 'Account', constraint: 'Account_email_key', table: 'Account' });
      expect(JSON.stringify(mapped.details)).not.toContain('a@x.io');
    });

    it('maps a foreign key violation to DatabaseConstraintError', async () => {
      const failure = await prisma.post.create({ data: { title: 't', authorUuid: 'missing' } }).catch((error: unknown) => error);

      const mapped = mapPrismaError(failure);

      expect(mapped).toBeInstanceOf(DatabaseConstraintError);
      expect(mapped.details).toMatchObject({ constraint: 'Post_authorUuid_fkey' });
      expect(JSON.stringify(mapped.details)).not.toContain('missing');
    });

    it('maps a missing record to NotFoundError', async () => {
      const failure = await prisma.account.update({ where: { uuid: 'missing' }, data: { rank: 1 } }).catch((error: unknown) => error);

      expect(mapPrismaError(failure)).toBeInstanceOf(NotFoundError);
    });

    it('classifies the driver adapter SQLSTATE of a raw query failure', async () => {
      const failure = await prisma.$queryRawUnsafe(`SELECT 'abc'::int`).catch((error: unknown) => error);

      expect(mapPrismaError(failure)).toBeInstanceOf(InvalidArgumentError);
    });

    it('binds the parameters of execute and scalars and maps their failures', async () => {
      const adapter = app.get(PostgresAdapter<ItemClient>);
      const value = "it's'; DROP TABLE accounts; --";

      await expect(adapter.execute('SELECT $1::text AS bound', [value])).resolves.toEqual([{ bound: value }]);
      await expect(adapter.scalars('SELECT $1::int + 1', [41])).resolves.toEqual([42]);
      await expect(adapter.execute('SELECT * FROM missing_table')).rejects.toBeInstanceOf(DatabaseQueryError);
    });

    it('maps errors that escape a unit of work', async () => {
      const runner = app.get(TransactionRunner);
      const adapter = app.get(PostgresAdapter<ItemClient>);
      await prisma.account.create({ data: { email: 'dup@x.io', rank: 1 } });

      await expect(
        runner.run(() => (adapter.client as unknown as ItemClient).account.create({ data: { email: 'dup@x.io', rank: 2 } })),
      ).rejects.toBeInstanceOf(DatabaseConstraintError);
    });
  });
});
