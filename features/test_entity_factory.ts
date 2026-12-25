import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Inject, Injectable, Module } from '@nestjs/common';
import type { DynamicModule, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { PrismaPg } from '@prisma/adapter-pg';
import { Transactional, TransactionRunner, CountCache, MySQLConfigSection, SQLiteConfigSection, StarRocksConfigSection, PostgresConfigSection } from '@archinest/core';
import { MySQLModule } from '@archinest/mysql';
import { StarRocksModule } from '@archinest/starrocks';
import { SQLiteModule } from '@archinest/sqlite';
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
import { account, portableEntities, postgresEntities } from './test_entity.js';
import type {
  AccountRow,
  BddAccount,
  BddEntities,
  BddPrismaClient,
  PostgresDriver,
  SearchTarget,
  SeedRow,
} from './test_entity.js';
import { ContainerManager, MySQLTestContainer, StarRocksTestContainer } from './test_containers.js';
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

  @Transactional()
  async createAccount(email: string, rank = 0): Promise<AccountRow> {
    return this.repository.addAccount(email, rank);
  }

  @Transactional()
  async createAndFail(email: string): Promise<void> {
    await this.repository.addAccount(email);
    throw new Error('boom');
  }

  @Transactional()
  async addNested(email: string): Promise<boolean> {
    await this.repository.addAccount(email);
    return this.repository.inTransaction;
  }

  @Transactional()
  async addTwo(fail: boolean): Promise<boolean> {
    await this.repository.addAccount('outer@bdd.test');
    const outer = this.repository.inTransaction;
    await this.addNested('inner@bdd.test');
    if (fail) throw new Error('boom');
    return outer;
  }

  @Transactional()
  async nestedFailure(): Promise<void> {
    await this.repository.addAccount('outer@bdd.test');
    await this.createAndFail('inner@bdd.test');
  }

  @Transactional()
  async swallowedFailure(): Promise<void> {
    await this.repository.addAccount('outer@bdd.test');
    await this.createAndFail('inner@bdd.test').catch(() => undefined);
  }

  @Transactional({ savepoint: true })
  async failInSavepoint(email: string): Promise<void> {
    await this.repository.addAccount(email);
    throw new Error('savepoint failed');
  }

  @Transactional()
  async outerWithSavepointOption(): Promise<void> {
    await this.repository.addAccount('kept@bdd.test');
    await this.failInSavepoint('discarded@bdd.test').catch(() => undefined);
  }

  @Transactional({ isolationLevel: 'SERIALIZABLE' })
  async serializable(): Promise<void> {
    await this.repository.addAccount('serializable@bdd.test');
  }

  @Transactional()
  async serializableInside(): Promise<void> {
    await this.serializable();
  }

  @Transactional({ propagation: 'requires-new' })
  async addIndependent(email: string): Promise<void> {
    await this.repository.addAccount(email);
  }

  @Transactional()
  async outerWithIndependent(): Promise<void> {
    await this.repository.addAccount('outer@bdd.test');
    await this.addIndependent('independent@bdd.test');
    throw new Error('outer failed');
  }

  @Transactional({ propagation: 'nested' })
  async addSavepoint(email: string): Promise<void> {
    await this.repository.addAccount(email);
    throw new Error('savepoint failed');
  }

  @Transactional()
  async outerWithSavepoint(): Promise<void> {
    await this.repository.addAccount('kept@bdd.test');
    await this.addSavepoint('discarded@bdd.test').catch(() => undefined);
  }

  @Transactional({ propagation: 'nested' })
  async levelTwo(): Promise<void> {
    await this.repository.addAccount('level-two@bdd.test');
    throw new Error('level two failed');
  }

  @Transactional({ propagation: 'nested' })
  async levelOne(): Promise<void> {
    await this.repository.addAccount('level-one@bdd.test');
    await this.levelTwo().catch(() => undefined);
  }

  @Transactional()
  async multilevel(): Promise<void> {
    await this.repository.addAccount('outer@bdd.test');
    await this.levelOne();
  }

  @Transactional({ propagation: 'nested' })
  async savepointAroundDefault(): Promise<void> {
    await this.repository.addAccount('savepoint@bdd.test');
    await this.createAndFail('default-inner@bdd.test');
  }

  @Transactional()
  async outerAroundMixedModes(): Promise<void> {
    await this.repository.addAccount('outer@bdd.test');
    await this.savepointAroundDefault();
  }

  @Transactional({ propagation: 'mandatory' })
  async needsTransaction(): Promise<void> {
    await this.repository.addAccount('mandatory@bdd.test');
  }

  @Transactional({ propagation: 'never' })
  async forbidsTransaction(): Promise<void> {
    await this.repository.addAccount('never@bdd.test');
  }

  @Transactional()
  async callForbidden(): Promise<void> {
    await this.forbidsTransaction();
  }

  @Transactional()
  async duplicate(email: string): Promise<void> {
    await this.repository.addAccount(email);
    await this.repository.addAccount(email);
  }

  @Transactional()
  async orphanPost(): Promise<void> {
    await this.repository.client.post.create({ data: { title: 'orphan', authorUuid: 'missing' } });
  }

  @Transactional()
  async updateRank(uuid: string, rank: number): Promise<void> {
    await this.repository.client.account.update({ where: { uuid }, data: { rank } });
  }

  @Transactional()
  async createWithPosts(email: string, titles: string[]): Promise<AccountRow> {
    const account = await this.repository.addAccount(email);
    for (const title of titles) await this.repository.client.post.create({ data: { title, authorUuid: account.uuid } });
    return account;
  }

  @Transactional()
  async createMixed(): Promise<void> {
    const account = await this.repository.addAccount('mixed@bdd.test');
    await this.repository.client.post.create({ data: { title: 'mixed post', authorUuid: account.uuid } });
    await this.repository.client.item.create({ data: { name: `item-${account.uuid}` } });
  }

  @Transactional()
  async transactionIds(): Promise<[string, string]> {
    return [await this.repository.transactionId(), await this.innerTransactionId()];
  }

  @Transactional()
  async innerTransactionId(): Promise<string> {
    return this.repository.transactionId();
  }

  @Transactional({ propagation: 'requires-new' })
  async independentTransactionId(): Promise<string> {
    return this.repository.transactionId();
  }

  @Transactional()
  async transactionIdsWithIndependent(): Promise<[string, string]> {
    return [await this.repository.transactionId(), await this.independentTransactionId()];
  }

  @Transactional()
  async observeTransaction(): Promise<void> {
    this.observed.push(this.repository.inTransaction);
    await this.nestedObserve();
    this.observed.push(this.repository.inTransaction);
  }

  @Transactional()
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
  runner: TransactionRunner;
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
    runner: app.get(TransactionRunner),
    postgres: app.get(PostgresAdapter),
    clientRef: app.get(PrismaClientRef),
  };
}

const BDD_ENTITIES = Symbol('BDD_ENTITIES');

@Injectable()
export class TypeOrmRepository {
  constructor(
    @Inject(TypeOrmAdapter) readonly db: TypeOrmAdapter,
    @Inject(BDD_ENTITIES) readonly entities: BddEntities,
  ) {}

  add(email: string, rank = 0): Promise<BddAccount> {
    return this.db.create(account(email, rank, null, this.entities));
  }

  addRaw(email: string): Promise<BddAccount> {
    return this.db.repository(this.entities.Account).save(account(email, 0, null, this.entities));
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

  @Transactional()
  async createAccount(email: string, rank = 0): Promise<BddAccount> {
    return this.repository.add(email, rank);
  }

  @Transactional()
  async createAndFail(email: string): Promise<void> {
    await this.repository.add(email);
    throw new Error('boom');
  }

  @Transactional()
  async addNested(email: string): Promise<boolean> {
    await this.repository.add(email);
    return this.repository.db.isInTransaction;
  }

  @Transactional()
  async addTwo(fail: boolean): Promise<boolean> {
    await this.repository.add('outer@bdd.test');
    const outer = this.repository.db.isInTransaction;
    await this.addNested('inner@bdd.test');
    if (fail) throw new Error('boom');
    return outer;
  }

  @Transactional()
  async nestedFailure(): Promise<void> {
    await this.repository.add('outer@bdd.test');
    await this.createAndFail('inner@bdd.test');
  }

  @Transactional()
  async swallowedFailure(): Promise<void> {
    await this.repository.add('outer@bdd.test');
    await this.createAndFail('inner@bdd.test').catch(() => undefined);
  }

  @Transactional({ savepoint: true })
  async failInSavepoint(email: string): Promise<void> {
    await this.repository.add(email);
    throw new Error('savepoint failed');
  }

  @Transactional()
  async outerWithSavepointOption(): Promise<void> {
    await this.repository.add('kept@bdd.test');
    await this.failInSavepoint('discarded@bdd.test').catch(() => undefined);
  }

  @Transactional({ isolationLevel: 'SERIALIZABLE' })
  async serializable(): Promise<void> {
    await this.repository.add('serializable@bdd.test');
  }

  @Transactional()
  async serializableInside(): Promise<void> {
    await this.serializable();
  }

  @Transactional({ propagation: 'requires-new' })
  async addIndependent(email: string): Promise<void> {
    await this.repository.add(email);
  }

  @Transactional()
  async outerWithIndependent(): Promise<void> {
    await this.repository.add('outer@bdd.test');
    await this.addIndependent('independent@bdd.test');
    throw new Error('outer failed');
  }

  @Transactional({ propagation: 'nested' })
  async addSavepoint(email: string): Promise<void> {
    await this.repository.add(email);
    throw new Error('savepoint failed');
  }

  @Transactional()
  async outerWithSavepoint(): Promise<void> {
    await this.repository.add('kept@bdd.test');
    await this.addSavepoint('discarded@bdd.test').catch(() => undefined);
  }

  @Transactional({ propagation: 'nested' })
  async levelTwo(): Promise<void> {
    await this.repository.add('level-two@bdd.test');
    throw new Error('level two failed');
  }

  @Transactional({ propagation: 'nested' })
  async levelOne(): Promise<void> {
    await this.repository.add('level-one@bdd.test');
    await this.levelTwo().catch(() => undefined);
  }

  @Transactional()
  async multilevel(): Promise<void> {
    await this.repository.add('outer@bdd.test');
    await this.levelOne();
  }

  @Transactional({ propagation: 'nested' })
  async savepointAroundDefault(): Promise<void> {
    await this.repository.add('savepoint@bdd.test');
    await this.createAndFail('default-inner@bdd.test');
  }

  @Transactional()
  async outerAroundMixedModes(): Promise<void> {
    await this.repository.add('outer@bdd.test');
    await this.savepointAroundDefault();
  }

  @Transactional({ propagation: 'mandatory' })
  async needsTransaction(): Promise<void> {
    await this.repository.add('mandatory@bdd.test');
  }

  @Transactional({ propagation: 'never' })
  async forbidsTransaction(): Promise<void> {
    await this.repository.add('never@bdd.test');
  }

  @Transactional()
  async callForbidden(): Promise<void> {
    await this.forbidsTransaction();
  }

  @Transactional()
  async duplicate(email: string): Promise<void> {
    await this.repository.add(email);
    await this.repository.add(email);
  }

  @Transactional()
  async duplicateThroughRepository(email: string): Promise<void> {
    await this.repository.addRaw(email);
    await this.repository.addRaw(email);
  }

  @Transactional()
  async orphanPost(): Promise<void> {
    const { driver } = this.repository.db.dataSource;
    const columns = ['uuid', 'title', 'authorUuid'].map((name) => driver.escape(name));
    const values = columns.map((_, index) => driver.createParameter(`orphan${index}`, index));
    await this.repository.db.execute(
      `INSERT INTO ${driver.escape('bdd_posts')} (${columns.join(', ')}) VALUES (${values.join(', ')})`,
      [randomUUID(), 'orphan', '00000000-0000-4000-8000-000000000000'],
    );
  }

  @Transactional()
  async updateRank(uuid: string, rank: number): Promise<void> {
    await this.repository.db.update(this.repository.entities.Account, uuid, { rank });
  }

  @Transactional()
  async createWithPosts(email: string, titles: string[]): Promise<BddAccount> {
    const author = await this.repository.add(email);
    await this.repository.db.bulkCreate(titles.map((title) => Object.assign(new this.repository.entities.Post(), { title, author })));
    return author;
  }

  @Transactional()
  async createMixed(): Promise<void> {
    const author = await this.repository.add('mixed@bdd.test');
    await this.repository.db.create(Object.assign(new this.repository.entities.Post(), { title: 'mixed post', author }));
  }

  @Transactional()
  async transactionIds(): Promise<[string, string]> {
    return [await this.repository.transactionId(), await this.innerTransactionId()];
  }

  @Transactional()
  async innerTransactionId(): Promise<string> {
    return this.repository.transactionId();
  }

  @Transactional({ propagation: 'requires-new' })
  async independentTransactionId(): Promise<string> {
    return this.repository.transactionId();
  }

  @Transactional()
  async transactionIdsWithIndependent(): Promise<[string, string]> {
    return [await this.repository.transactionId(), await this.independentTransactionId()];
  }

  @Transactional()
  async observeTransaction(): Promise<void> {
    this.observed.push(this.repository.db.isInTransaction);
    await this.nestedObserve();
    this.observed.push(this.repository.db.isInTransaction);
  }

  @Transactional()
  async nestedObserve(): Promise<void> {
    this.observed.push(this.repository.db.isInTransaction);
  }

  outside(): boolean {
    return this.repository.db.isInTransaction;
  }
}

@Module({})
class TypeOrmLogicModule {
  static register(entities: BddEntities): DynamicModule {
    return {
      module: TypeOrmLogicModule,
      providers: [{ provide: BDD_ENTITIES, useValue: entities }, TypeOrmRepository, TypeOrmUnitOfWork],
      exports: [TypeOrmRepository, TypeOrmUnitOfWork],
    };
  }
}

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

  countExplains(): number {
    return this.queries.filter((query) => query.startsWith('EXPLAIN')).length;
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
  runner: TransactionRunner;
  service: TypeOrmService;
  port: TypeOrmAdapterPort;
  recorder: QueryRecorder;
  config: PostgresConfigSection;
  dialect: Dialect;
  entities: BddEntities;
}

export type Dialect = 'postgres' | 'sqlite' | 'mysql' | 'starrocks';

export interface TypeOrmBootOptions {
  dialect?: Dialect;
  style?: 'forRoot' | 'forRootAsync';
  countThreshold?: number;
  settings?: Partial<PostgresConfigSection>;
}

function withPoolSize<T extends PostgresConfigSection | MySQLConfigSection>(config: T, size: number): T {
  config.POOL.SIZE = size;
  config.POOL.MAX_OVERFLOW = 0;
  return config;
}

export async function typeOrmConfig(settings: Partial<PostgresConfigSection> = {}): Promise<PostgresConfigSection> {
  const url = new URL(await ContainerManager.get('postgres').ensureDatabase('archinest_typeorm'));
  return Object.assign(withPoolSize(new PostgresConfigSection(), 5), {
    HOST: url.hostname,
    PORT: Number(url.port),
    USERNAME: decodeURIComponent(url.username),
    PASSWORD: decodeURIComponent(url.password),
    DATABASE: url.pathname.slice(1),
    SYNCHRONIZE: true,
    ...settings,
  });
}

export function mysqlConfig(settings: Partial<MySQLConfigSection> = {}): MySQLConfigSection {
  const container = ContainerManager.get('mysql');
  return Object.assign(withPoolSize(new MySQLConfigSection(), 5), {
    HOST: container.host,
    PORT: container.port,
    USERNAME: MySQLTestContainer.username,
    PASSWORD: MySQLTestContainer.password,
    DATABASE: MySQLTestContainer.database,
    SSL_MODE: 'verify_ca',
    SSL_CA: container.caFile,
    ...settings,
  });
}

export function starRocksConfig(settings: Partial<StarRocksConfigSection> = {}): StarRocksConfigSection {
  const container = ContainerManager.get('starrocks');
  return Object.assign(withPoolSize(new StarRocksConfigSection(), 2), {
    HOST: container.host,
    PORT: container.port,
    USERNAME: StarRocksTestContainer.username,
    DATABASE: StarRocksTestContainer.database,
    ...settings,
  });
}

const STARROCKS_TABLES: readonly [string, string][] = [
  ['bdd_accounts', '`email` VARCHAR(255), `rank` INT, `description` VARCHAR(255)'],
  ['bdd_posts', '`title` VARCHAR(255), `stars` INT, `authorUuid` VARCHAR(36)'],
];

async function resetTables(dialect: Dialect, dataSource: DataSource): Promise<void> {
  if (dialect === 'postgres') await dataSource.query('TRUNCATE TABLE "bdd_posts", "bdd_accounts" CASCADE');
  if (dialect === 'mysql') {
    await dataSource.query('DELETE FROM `bdd_posts`');
    await dataSource.query('DELETE FROM `bdd_accounts`');
  }
  if (dialect !== 'starrocks') return;
  for (const [table, columns] of STARROCKS_TABLES) {
    const deleted = table === 'bdd_accounts' ? ', `deletedAt` DATETIME' : '';
    await dataSource.query(`DROP TABLE IF EXISTS \`${table}\``);
    await dataSource.query(
      `CREATE TABLE \`${table}\` (\`uuid\` VARCHAR(36) NOT NULL, \`createdAt\` DATETIME, \`updatedAt\` DATETIME${deleted}, ${columns}) ` +
        'PRIMARY KEY (`uuid`) DISTRIBUTED BY HASH(`uuid`) BUCKETS 1 PROPERTIES ("replication_num" = "1")',
    );
  }
}

interface DialectModule {
  entities: BddEntities;
  config: PostgresConfigSection;
  module: DynamicModule;
}

async function sqlModule(boot: TypeOrmBootOptions, recorder: QueryRecorder): Promise<DialectModule> {
  const style = boot.style ?? 'forRoot';
  const threshold = boot.countThreshold === undefined ? {} : { countThreshold: boot.countThreshold };
  const overrides = { logger: recorder, logging: ['query' as const] };
  if (boot.dialect === 'sqlite') {
    const entities = portableEntities;
    const options = {
      config: Object.assign(new SQLiteConfigSection(), { SYNCHRONIZE: true, FOREIGN_KEYS: true }),
      entities: [entities.Account, entities.Post],
      overrides,
      ...threshold,
    };
    const module =
      style === 'forRoot' ? SQLiteModule.forRoot(options) : SQLiteModule.forRootAsync({ useFactory: () => options });
    return { entities, config: new PostgresConfigSection(), module };
  }
  if (boot.dialect === 'mysql' || boot.dialect === 'starrocks') {
    const entities = portableEntities;
    const shared = { entities: [entities.Account, entities.Post], overrides, ...threshold };
    if (boot.dialect === 'mysql') {
      const options = {
        config: mysqlConfig({ SYNCHRONIZE: true }),
        ...shared,
        overrides: { ...overrides, dropSchema: true },
      };
      const module = style === 'forRoot' ? MySQLModule.forRoot(options) : MySQLModule.forRootAsync({ useFactory: () => options });
      return { entities, config: new PostgresConfigSection(), module };
    }
    const options = { config: starRocksConfig(), ...shared };
    const module =
      style === 'forRoot' ? StarRocksModule.forRoot(options) : StarRocksModule.forRootAsync({ useFactory: () => options });
    return { entities, config: new PostgresConfigSection(), module };
  }
  const entities = postgresEntities;
  const config = await typeOrmConfig(boot.settings);
  const options: TypeOrmModuleOptions = { config, entities: [entities.Account, entities.Post], overrides, ...threshold };
  const module =
    style === 'forRoot' ? TypeOrmModule.forRoot(options) : TypeOrmModule.forRootAsync({ useFactory: () => options });
  return { entities, config, module };
}

function causes(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const code = (error as { code?: unknown }).code;
  const own = typeof code === 'string' ? `${code} ${error.message}` : error.message;
  return error.cause === undefined ? own : `${causes(error.cause)} <- ${own}`;
}

export async function bootTypeOrmHarness(boot: TypeOrmBootOptions = {}): Promise<TypeOrmHarness> {
  const recorder = new QueryRecorder();
  const dialect = boot.dialect ?? 'postgres';
  const { entities, config, module } = await sqlModule(boot, recorder);

  @Module({ imports: [module, TypeOrmLogicModule.register(entities)] })
  class TypeOrmTestModule {}

  const app = await NestFactory.createApplicationContext(TypeOrmTestModule, { logger: false, abortOnError: false }).catch(
    (error: unknown) => {
      throw new Error(`could not boot the ${dialect} application: ${causes(error)}`, { cause: error });
    },
  );
  const dataSource = app.get(DataSource);
  await resetTables(dialect, dataSource);
  recorder.reset();
  return {
    app,
    dataSource,
    db: app.get(TypeOrmAdapter),
    unitOfWork: app.get(TypeOrmUnitOfWork),
    repository: app.get(TypeOrmRepository),
    runner: app.get(TransactionRunner),
    service: app.get(TypeOrmService),
    port: app.get(TypeOrmAdapterPort),
    recorder,
    config,
    dialect,
    entities,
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
  const { dataSource, db, entities } = harness;
  const accounts = () => dataSource.getRepository(entities.Account);
  const posts = () => dataSource.getRepository(entities.Post);
  return {
    name: 'typeorm',
    unitOfWork: harness.unitOfWork,
    get inTransaction() {
      return db.isInTransaction;
    },
    addAccount: (email, rank) => harness.repository.add(email, rank),
    accountCount: () => accounts().count({ withDeleted: true }),
    accountEmails: async () => (await accounts().find()).map((row) => row.email),
    findAccount: (uuid) => db.getByUuid(entities.Account, uuid),
    postCount: (authorUuid) => posts().count({ where: { author: { uuid: authorUuid } } }),
    totalPostCount: () => posts().count(),
    extraEntityCount: () => posts().count(),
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
  let countCache: CountCache | undefined;
  const delegate = {
    fields: client.account.fields,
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
        ...(settings.countThreshold === undefined ? {} : { countThreshold: settings.countThreshold }),
        ...(countCache === undefined ? {} : { countCache: { cache: countCache, model: 'account' } }),
      });
      return {
        ...result,
        items: result.items.map((row) => ({ uuid: row.uuid, email: row.email, rank: row.rank, description: row.nickname })),
      };
    },
    countQueries: () => counts,
    countExplains: () => 0,
    resetCountQueries: () => {
      counts = 0;
    },
    enableCountCache: (ttlSeconds) => {
      countCache = new CountCache({ ttlSeconds });
    },
    field: (logical) => (logical === 'description' ? 'nickname' : logical),
  };
}

export function typeOrmSearchTarget(harness: TypeOrmHarness): SearchTarget {
  const { db, recorder } = harness;
  return {
    name: 'typeorm',
    async seed(rows) {
      await db.bulkCreate(
        rows.map((row) => account(`${uniqueName('seed')}@bdd.test`, row.rank, row.description, harness.entities)),
      );
      recorder.reset();
    },
    async search(query, settings = {}) {
      const result = await db.search(
        harness.entities.Account,
        query,
        settings.countThreshold === undefined ? {} : { countThreshold: settings.countThreshold },
      );
      return {
        ...result,
        items: result.items.map((row) => ({ uuid: row.uuid, email: row.email, rank: row.rank, description: row.description })),
      };
    },
    countQueries: () => recorder.countQueries(),
    countExplains: () => recorder.countExplains(),
    resetCountQueries: () => recorder.reset(),
    enableCountCache: (ttlSeconds) => {
      harness.service.settings.countCache = new CountCache({ ttlSeconds });
    },
    field: (logical) => logical,
  };
}

export function numberedRows(count: number, prefix: string): SeedRow[] {
  return Array.from({ length: count }, (_, index) => ({
    description: `${prefix}-${String(index).padStart(2, '0')}`,
    rank: index,
  }));
}

export async function queryOnce(kind: string, sql: string, settings: Partial<PostgresConfigSection>): Promise<string> {
  const config = await typeOrmConfig({ ...settings, SYNCHRONIZE: false });
  if (kind === 'prisma') {
    const pool = buildPostgresPoolConfig(config) as ConstructorParameters<typeof PrismaPg>[0];
    const connection = await new PrismaPg(pool).connect();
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
