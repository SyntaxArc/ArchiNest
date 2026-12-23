import 'reflect-metadata';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Inject, Injectable, Module } from '@nestjs/common';
import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { PrismaPg } from '@prisma/adapter-pg';
import { Atomic, AtomicRunner, TypeOrmConfigSection } from '@archinest/core';
import { PostgresAdapter, PostgresModule, PrismaClientRef, buildPostgresPoolConfig, searchPrisma } from '@archinest/postgres-prisma';
import type { PostgresModuleOptions } from '@archinest/postgres-prisma';
import {
  TypeOrmAdapter,
  TypeOrmAdapterPort,
  TypeOrmModule,
  TypeOrmService,
  buildPostgresDataSourceOptions,
} from '@archinest/postgres-typeorm';
import type { TypeOrmModuleOptions } from '@archinest/postgres-typeorm';
import { DataSource } from 'typeorm';
import type { Logger } from 'typeorm';
import { BddAccount, BddPost, account } from './test_entity.js';
import type {
  AccountRow,
  BddPrismaClient,
  PostgresDriver,
  SearchTarget,
  SeedRow,
} from './test_entity.js';
import { ContainerManager } from './test_containers.js';
import { uniqueName } from './test_helpers.js';

type ClientConstructor = new (options: unknown) => BddPrismaClient;

const generatedClient = pathToFileURL(
  join(import.meta.dirname, '../packages/postgres-prisma/test/fixtures/generated/client.ts'),
).href;

export async function createPrismaClient(): Promise<BddPrismaClient> {
  const url = await ContainerManager.get('postgres').preparePrismaDatabase();
  const module = (await import(generatedClient)) as { PrismaClient: ClientConstructor };
  return new module.PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
}

export async function clearPrismaTables(client: BddPrismaClient): Promise<void> {
  await client.post.deleteMany();
  await client.account.deleteMany();
  await client.item.deleteMany();
}

@Injectable()
export class PrismaRepository {
  constructor(@Inject(PostgresAdapter) private readonly postgres: PostgresAdapter) {}

  get client(): BddPrismaClient {
    return this.postgres.client as unknown as BddPrismaClient;
  }

  get inTransaction(): boolean {
    return this.postgres.isInTransaction;
  }

  addAccount(email: string, rank = 0): Promise<AccountRow> {
    return this.client.account.create({ data: { email, rank } });
  }

  async transactionId(): Promise<string> {
    const rows = (await this.client.$queryRawUnsafe('SELECT pg_current_xact_id()::text AS id')) as { id: string }[];
    return rows[0]?.id as string;
  }
}

@Injectable()
export class PrismaUnitOfWork {
  readonly observed: boolean[] = [];

  constructor(@Inject(PrismaRepository) private readonly repository: PrismaRepository) {}

  @Atomic()
  async createAccount(email: string, rank = 0): Promise<AccountRow> {
    return this.repository.addAccount(email, rank);
  }

  @Atomic()
  async createAndFail(email: string): Promise<void> {
    await this.repository.addAccount(email);
    throw new Error('boom');
  }

  @Atomic()
  async addNested(email: string): Promise<boolean> {
    await this.repository.addAccount(email);
    return this.repository.inTransaction;
  }

  @Atomic()
  async addTwo(fail: boolean): Promise<boolean> {
    await this.repository.addAccount('outer@bdd.test');
    const outer = this.repository.inTransaction;
    await this.addNested('inner@bdd.test');
    if (fail) throw new Error('boom');
    return outer;
  }

  @Atomic()
  async nestedFailure(): Promise<void> {
    await this.repository.addAccount('outer@bdd.test');
    await this.createAndFail('inner@bdd.test');
  }

  @Atomic({ propagation: 'requires-new' })
  async addIndependent(email: string): Promise<void> {
    await this.repository.addAccount(email);
  }

  @Atomic()
  async outerWithIndependent(): Promise<void> {
    await this.repository.addAccount('outer@bdd.test');
    await this.addIndependent('independent@bdd.test');
    throw new Error('outer failed');
  }

  @Atomic({ propagation: 'nested' })
  async addSavepoint(email: string): Promise<void> {
    await this.repository.addAccount(email);
    throw new Error('savepoint failed');
  }

  @Atomic()
  async outerWithSavepoint(): Promise<void> {
    await this.repository.addAccount('kept@bdd.test');
    await this.addSavepoint('discarded@bdd.test').catch(() => undefined);
  }

  @Atomic({ propagation: 'nested' })
  async levelTwo(): Promise<void> {
    await this.repository.addAccount('level-two@bdd.test');
    throw new Error('level two failed');
  }

  @Atomic({ propagation: 'nested' })
  async levelOne(): Promise<void> {
    await this.repository.addAccount('level-one@bdd.test');
    await this.levelTwo().catch(() => undefined);
  }

  @Atomic()
  async multilevel(): Promise<void> {
    await this.repository.addAccount('outer@bdd.test');
    await this.levelOne();
  }

  @Atomic({ propagation: 'nested' })
  async savepointAroundDefault(): Promise<void> {
    await this.repository.addAccount('savepoint@bdd.test');
    await this.createAndFail('default-inner@bdd.test');
  }

  @Atomic()
  async outerAroundMixedModes(): Promise<void> {
    await this.repository.addAccount('outer@bdd.test');
    await this.savepointAroundDefault();
  }

  @Atomic({ propagation: 'mandatory' })
  async needsTransaction(): Promise<void> {
    await this.repository.addAccount('mandatory@bdd.test');
  }

  @Atomic({ propagation: 'never' })
  async forbidsTransaction(): Promise<void> {
    await this.repository.addAccount('never@bdd.test');
  }

  @Atomic()
  async callForbidden(): Promise<void> {
    await this.forbidsTransaction();
  }

  @Atomic()
  async duplicate(email: string): Promise<void> {
    await this.repository.addAccount(email);
    await this.repository.addAccount(email);
  }

  @Atomic()
  async orphanPost(): Promise<void> {
    await this.repository.client.post.create({ data: { title: 'orphan', authorUuid: 'missing' } });
  }

  @Atomic()
  async updateRank(uuid: string, rank: number): Promise<void> {
    await this.repository.client.account.update({ where: { uuid }, data: { rank } });
  }

  @Atomic()
  async createWithPosts(email: string, titles: string[]): Promise<AccountRow> {
    const account = await this.repository.addAccount(email);
    for (const title of titles) await this.repository.client.post.create({ data: { title, authorUuid: account.uuid } });
    return account;
  }

  @Atomic()
  async createMixed(): Promise<void> {
    const account = await this.repository.addAccount('mixed@bdd.test');
    await this.repository.client.post.create({ data: { title: 'mixed post', authorUuid: account.uuid } });
    await this.repository.client.item.create({ data: { name: `item-${account.uuid}` } });
  }

  @Atomic()
  async transactionIds(): Promise<[string, string]> {
    return [await this.repository.transactionId(), await this.innerTransactionId()];
  }

  @Atomic()
  async innerTransactionId(): Promise<string> {
    return this.repository.transactionId();
  }

  @Atomic({ propagation: 'requires-new' })
  async independentTransactionId(): Promise<string> {
    return this.repository.transactionId();
  }

  @Atomic()
  async transactionIdsWithIndependent(): Promise<[string, string]> {
    return [await this.repository.transactionId(), await this.independentTransactionId()];
  }

  @Atomic()
  async observeTransaction(): Promise<void> {
    this.observed.push(this.repository.inTransaction);
    await this.nestedObserve();
    this.observed.push(this.repository.inTransaction);
  }

  @Atomic()
  async nestedObserve(): Promise<void> {
    this.observed.push(this.repository.inTransaction);
  }

  outside(): boolean {
    return this.repository.inTransaction;
  }
}

@Module({ providers: [PrismaRepository, PrismaUnitOfWork], exports: [PrismaRepository, PrismaUnitOfWork] })
class PrismaLogicModule {}

export interface PrismaHarness {
  app: INestApplicationContext;
  client: BddPrismaClient;
  unitOfWork: PrismaUnitOfWork;
  repository: PrismaRepository;
  runner: AtomicRunner;
  postgres: PostgresAdapter;
  clientRef: unknown;
}

export type PrismaModuleStyle = 'forRoot' | 'forRootAsync';

export async function bootPrismaHarness(style: PrismaModuleStyle = 'forRoot'): Promise<PrismaHarness> {
  const client = await createPrismaClient();
  const options: PostgresModuleOptions = { client };

  @Module({
    imports: [
      style === 'forRoot' ? PostgresModule.forRoot(options) : PostgresModule.forRootAsync({ useFactory: () => options }),
      PrismaLogicModule,
    ],
  })
  class PrismaTestModule {}

  const app = await NestFactory.createApplicationContext(PrismaTestModule, { logger: false, abortOnError: false });
  await clearPrismaTables(client);
  return {
    app,
    client,
    unitOfWork: app.get(PrismaUnitOfWork),
    repository: app.get(PrismaRepository),
    runner: app.get(AtomicRunner),
    postgres: app.get(PostgresAdapter),
    clientRef: app.get(PrismaClientRef),
  };
}

@Injectable()
export class TypeOrmRepository {
  constructor(@Inject(TypeOrmAdapter) readonly db: TypeOrmAdapter) {}

  add(email: string, rank = 0): Promise<BddAccount> {
    return this.db.create(account(email, rank));
  }

  addRaw(email: string): Promise<BddAccount> {
    return this.db.repository(BddAccount).save(account(email));
  }

  async transactionId(): Promise<string> {
    const rows = await this.db.execute<{ id: string }[]>('SELECT pg_current_xact_id()::text AS id');
    return rows[0]?.id as string;
  }
}

@Injectable()
export class TypeOrmUnitOfWork {
  readonly observed: boolean[] = [];

  constructor(@Inject(TypeOrmRepository) private readonly repository: TypeOrmRepository) {}

  @Atomic()
  async createAccount(email: string, rank = 0): Promise<BddAccount> {
    return this.repository.add(email, rank);
  }

  @Atomic()
  async createAndFail(email: string): Promise<void> {
    await this.repository.add(email);
    throw new Error('boom');
  }

  @Atomic()
  async addNested(email: string): Promise<boolean> {
    await this.repository.add(email);
    return this.repository.db.isInTransaction;
  }

  @Atomic()
  async addTwo(fail: boolean): Promise<boolean> {
    await this.repository.add('outer@bdd.test');
    const outer = this.repository.db.isInTransaction;
    await this.addNested('inner@bdd.test');
    if (fail) throw new Error('boom');
    return outer;
  }

  @Atomic()
  async nestedFailure(): Promise<void> {
    await this.repository.add('outer@bdd.test');
    await this.createAndFail('inner@bdd.test');
  }

  @Atomic({ propagation: 'requires-new' })
  async addIndependent(email: string): Promise<void> {
    await this.repository.add(email);
  }

  @Atomic()
  async outerWithIndependent(): Promise<void> {
    await this.repository.add('outer@bdd.test');
    await this.addIndependent('independent@bdd.test');
    throw new Error('outer failed');
  }

  @Atomic({ propagation: 'nested' })
  async addSavepoint(email: string): Promise<void> {
    await this.repository.add(email);
    throw new Error('savepoint failed');
  }

  @Atomic()
  async outerWithSavepoint(): Promise<void> {
    await this.repository.add('kept@bdd.test');
    await this.addSavepoint('discarded@bdd.test').catch(() => undefined);
  }

  @Atomic({ propagation: 'nested' })
  async levelTwo(): Promise<void> {
    await this.repository.add('level-two@bdd.test');
    throw new Error('level two failed');
  }

  @Atomic({ propagation: 'nested' })
  async levelOne(): Promise<void> {
    await this.repository.add('level-one@bdd.test');
    await this.levelTwo().catch(() => undefined);
  }

  @Atomic()
  async multilevel(): Promise<void> {
    await this.repository.add('outer@bdd.test');
    await this.levelOne();
  }

  @Atomic({ propagation: 'nested' })
  async savepointAroundDefault(): Promise<void> {
    await this.repository.add('savepoint@bdd.test');
    await this.createAndFail('default-inner@bdd.test');
  }

  @Atomic()
  async outerAroundMixedModes(): Promise<void> {
    await this.repository.add('outer@bdd.test');
    await this.savepointAroundDefault();
  }

  @Atomic({ propagation: 'mandatory' })
  async needsTransaction(): Promise<void> {
    await this.repository.add('mandatory@bdd.test');
  }

  @Atomic({ propagation: 'never' })
  async forbidsTransaction(): Promise<void> {
    await this.repository.add('never@bdd.test');
  }

  @Atomic()
  async callForbidden(): Promise<void> {
    await this.forbidsTransaction();
  }

  @Atomic()
  async duplicate(email: string): Promise<void> {
    await this.repository.add(email);
    await this.repository.add(email);
  }

  @Atomic()
  async duplicateThroughRepository(email: string): Promise<void> {
    await this.repository.addRaw(email);
    await this.repository.addRaw(email);
  }

  @Atomic()
  async orphanPost(): Promise<void> {
    await this.repository.db.execute('INSERT INTO "bdd_posts" ("title", "authorUuid") VALUES ($1, $2)', [
      'orphan',
      '00000000-0000-4000-8000-000000000000',
    ]);
  }

  @Atomic()
  async updateRank(uuid: string, rank: number): Promise<void> {
    await this.repository.db.update(BddAccount, uuid, { rank });
  }

  @Atomic()
  async createWithPosts(email: string, titles: string[]): Promise<BddAccount> {
    const author = await this.repository.add(email);
    await this.repository.db.bulkCreate(titles.map((title) => Object.assign(new BddPost(), { title, author })));
    return author;
  }

  @Atomic()
  async createMixed(): Promise<void> {
    const author = await this.repository.add('mixed@bdd.test');
    await this.repository.db.create(Object.assign(new BddPost(), { title: 'mixed post', author }));
  }

  @Atomic()
  async transactionIds(): Promise<[string, string]> {
    return [await this.repository.transactionId(), await this.innerTransactionId()];
  }

  @Atomic()
  async innerTransactionId(): Promise<string> {
    return this.repository.transactionId();
  }

  @Atomic({ propagation: 'requires-new' })
  async independentTransactionId(): Promise<string> {
    return this.repository.transactionId();
  }

  @Atomic()
  async transactionIdsWithIndependent(): Promise<[string, string]> {
    return [await this.repository.transactionId(), await this.independentTransactionId()];
  }

  @Atomic()
  async observeTransaction(): Promise<void> {
    this.observed.push(this.repository.db.isInTransaction);
    await this.nestedObserve();
    this.observed.push(this.repository.db.isInTransaction);
  }

  @Atomic()
  async nestedObserve(): Promise<void> {
    this.observed.push(this.repository.db.isInTransaction);
  }

  outside(): boolean {
    return this.repository.db.isInTransaction;
  }
}

@Module({ providers: [TypeOrmRepository, TypeOrmUnitOfWork], exports: [TypeOrmRepository, TypeOrmUnitOfWork] })
class TypeOrmLogicModule {}

export class QueryRecorder implements Logger {
  readonly queries: string[] = [];

  logQuery(query: string): void {
    this.queries.push(query);
  }

  logQueryError(): void {}
  logQuerySlow(): void {}
  logSchemaBuild(): void {}
  logMigration(): void {}
  log(): void {}

  countQueries(): number {
    return this.queries.filter((query) => /COUNT\(/i.test(query)).length;
  }

  reset(): void {
    this.queries.length = 0;
  }
}

export interface TypeOrmHarness {
  app: INestApplicationContext;
  dataSource: DataSource;
  db: TypeOrmAdapter;
  unitOfWork: TypeOrmUnitOfWork;
  repository: TypeOrmRepository;
  runner: AtomicRunner;
  service: TypeOrmService;
  port: TypeOrmAdapterPort;
  recorder: QueryRecorder;
  config: TypeOrmConfigSection;
}

export interface TypeOrmBootOptions {
  style?: 'forRoot' | 'forRootAsync';
  countThreshold?: number;
  settings?: Partial<TypeOrmConfigSection>;
}

export async function typeOrmConfig(settings: Partial<TypeOrmConfigSection> = {}): Promise<TypeOrmConfigSection> {
  const url = new URL(await ContainerManager.get('postgres').ensureDatabase('archinest_typeorm'));
  return Object.assign(new TypeOrmConfigSection(), {
    HOST: url.hostname,
    PORT: Number(url.port),
    USERNAME: decodeURIComponent(url.username),
    PASSWORD: decodeURIComponent(url.password),
    DATABASE: url.pathname.slice(1),
    POOL_SIZE: 5,
    SYNCHRONIZE: true,
    ...settings,
  });
}

export async function bootTypeOrmHarness(boot: TypeOrmBootOptions = {}): Promise<TypeOrmHarness> {
  const config = await typeOrmConfig(boot.settings);
  const recorder = new QueryRecorder();
  const options: TypeOrmModuleOptions = {
    config,
    entities: [BddAccount, BddPost],
    overrides: { logger: recorder, logging: ['query'] },
    ...(boot.countThreshold === undefined ? {} : { countThreshold: boot.countThreshold }),
  };

  @Module({
    imports: [
      boot.style === 'forRootAsync' ? TypeOrmModule.forRootAsync({ useFactory: () => options }) : TypeOrmModule.forRoot(options),
      TypeOrmLogicModule,
    ],
  })
  class TypeOrmTestModule {}

  const app = await NestFactory.createApplicationContext(TypeOrmTestModule, { logger: false, abortOnError: false });
  const dataSource = app.get(DataSource);
  await dataSource.query('TRUNCATE TABLE "bdd_posts", "bdd_accounts" CASCADE');
  recorder.reset();
  return {
    app,
    dataSource,
    db: app.get(TypeOrmAdapter),
    unitOfWork: app.get(TypeOrmUnitOfWork),
    repository: app.get(TypeOrmRepository),
    runner: app.get(AtomicRunner),
    service: app.get(TypeOrmService),
    port: app.get(TypeOrmAdapterPort),
    recorder,
    config,
  };
}

export function prismaDriver(harness: PrismaHarness): PostgresDriver {
  const { client } = harness;
  return {
    name: 'prisma',
    unitOfWork: harness.unitOfWork,
    get inTransaction() {
      return harness.postgres.isInTransaction;
    },
    addAccount: (email, rank) => harness.repository.addAccount(email, rank),
    accountCount: () => client.account.count(),
    accountEmails: async () => (await client.account.findMany()).map((row) => row.email),
    findAccount: (uuid) => client.account.findUnique({ where: { uuid } }),
    postCount: (authorUuid) => client.post.count({ where: { authorUuid } }),
    totalPostCount: () => client.post.count(),
    extraEntityCount: () => client.item.count(),
    ping: async () => {
      await client.$queryRawUnsafe('SELECT 1');
    },
  };
}

export function typeOrmDriver(harness: TypeOrmHarness): PostgresDriver {
  const { dataSource, db } = harness;
  const accounts = () => dataSource.getRepository(BddAccount);
  return {
    name: 'typeorm',
    unitOfWork: harness.unitOfWork,
    get inTransaction() {
      return db.isInTransaction;
    },
    addAccount: (email, rank) => harness.repository.add(email, rank),
    accountCount: () => accounts().count({ withDeleted: true }),
    accountEmails: async () => (await accounts().find()).map((row) => row.email),
    findAccount: (uuid) => db.getByUuid(BddAccount, uuid),
    postCount: (authorUuid) => dataSource.getRepository(BddPost).count({ where: { author: { uuid: authorUuid } } }),
    totalPostCount: () => dataSource.getRepository(BddPost).count(),
    extraEntityCount: () => dataSource.getRepository(BddPost).count(),
    ping: async () => {
      await db.execute('SELECT 1');
    },
  };
}

interface PrismaAccount {
  uuid: string;
  email: string;
  rank: number;
  nickname: string | null;
}

export function prismaSearchTarget(harness: PrismaHarness): SearchTarget {
  const { client } = harness;
  let counts = 0;
  const delegate = {
    findMany: (args: object) => client.account.findMany(args),
    count: (args: object) => {
      counts += 1;
      return client.account.count(args);
    },
  };
  return {
    name: 'prisma',
    async seed(rows) {
      await client.account.createMany({
        data: rows.map((row) => ({ email: `${uniqueName('seed')}@bdd.test`, rank: row.rank, nickname: row.description })),
      });
    },
    async search(query, settings = {}) {
      const result = await searchPrisma<PrismaAccount>(delegate, query, {
        ...(settings.maxItems === undefined ? {} : { maxItems: settings.maxItems }),
        ...(settings.where === undefined ? {} : { where: settings.where }),
      });
      return {
        ...result,
        items: result.items.map((row) => ({ uuid: row.uuid, email: row.email, rank: row.rank, description: row.nickname })),
      };
    },
    countQueries: () => counts,
    resetCountQueries: () => {
      counts = 0;
    },
    field: (logical) => (logical === 'description' ? 'nickname' : logical),
  };
}

export function typeOrmSearchTarget(harness: TypeOrmHarness): SearchTarget {
  const { db, recorder } = harness;
  return {
    name: 'typeorm',
    async seed(rows) {
      await db.bulkCreate(rows.map((row) => account(`${uniqueName('seed')}@bdd.test`, row.rank, row.description)));
      recorder.reset();
    },
    async search(query, settings = {}) {
      const result = await db.search(
        BddAccount,
        query,
        settings.countThreshold === undefined ? {} : { countThreshold: settings.countThreshold },
      );
      return {
        ...result,
        items: result.items.map((row) => ({ uuid: row.uuid, email: row.email, rank: row.rank, description: row.description })),
      };
    },
    countQueries: () => recorder.countQueries(),
    resetCountQueries: () => recorder.reset(),
    field: (logical) => logical,
  };
}

export function numberedRows(count: number, prefix: string): SeedRow[] {
  return Array.from({ length: count }, (_, index) => ({
    description: `${prefix}-${String(index).padStart(2, '0')}`,
    rank: index,
  }));
}

export async function queryOnce(kind: string, sql: string, settings: Partial<TypeOrmConfigSection>): Promise<string> {
  const config = await typeOrmConfig({ ...settings, SYNCHRONIZE: false });
  if (kind === 'prisma') {
    const connection = await new PrismaPg(buildPostgresPoolConfig(config)).connect();
    try {
      const result = await connection.queryRaw({ sql, args: [], argTypes: [] });
      return String(result.rows[0]?.[0]);
    } finally {
      await connection.dispose();
    }
  }
  assert.equal(kind, 'typeorm', `unknown driver ${kind}`);
  const source = new DataSource(buildPostgresDataSourceOptions({ config }));
  await source.initialize();
  try {
    const rows = (await source.query(sql)) as Record<string, unknown>[];
    return String(Object.values(rows[0] ?? {})[0]);
  } finally {
    await source.destroy();
  }
}
