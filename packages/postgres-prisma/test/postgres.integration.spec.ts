import 'reflect-metadata';
import { Injectable, Module } from '@nestjs/common';
import type { INestApplicationContext } from '@nestjs/common';
import { Atomic } from '@archinest/core';
import { NestFactory } from '@nestjs/core';
import { PrismaPg } from '@prisma/adapter-pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PostgresAdapter, PostgresModule, PrismaService, PrismaClientRef } from '../src/index.js';

const databaseUrl = process.env['ARCHINEST_TEST_DATABASE_URL'];

interface ItemDelegate {
  create(args: { data: { name: string } }): Promise<unknown>;
  count(): Promise<number>;
  deleteMany(): Promise<unknown>;
}

interface ItemClient {
  item: ItemDelegate;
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

    @Atomic()
    async addNested(name: string): Promise<boolean> {
      await this.repository.create(name);
      return this.postgres.isInTransaction;
    }

    @Atomic()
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
});
