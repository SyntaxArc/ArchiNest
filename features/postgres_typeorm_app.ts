import 'reflect-metadata';
import { Inject, Injectable, Module } from '@nestjs/common';
import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Atomic, AtomicRunner, TypeOrmConfigSection } from '@archinest/core';
import { TypeOrmAdapter, TypeOrmAdapterPort, TypeOrmModule, TypeOrmService } from '@archinest/postgres-typeorm';
import type { TypeOrmModuleOptions } from '@archinest/postgres-typeorm';
import { DataSource } from 'typeorm';
import type { Logger } from 'typeorm';
import { BddAccount, BddPost, account } from './postgres_typeorm_entities.js';
import { ContainerManager } from './test_containers.js';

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
