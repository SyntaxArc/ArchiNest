import 'reflect-metadata';
import { Inject, Injectable, Module } from '@nestjs/common';
import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Atomic, AtomicRunner } from '@archinest/core';
import { PostgresAdapter, PostgresModule, PrismaClientRef } from '@archinest/postgres-prisma';
import type { PostgresModuleOptions } from '@archinest/postgres-prisma';
import { clearPrismaTables, createPrismaClient } from './postgres-prisma-client.js';
import type { AccountRow, BddPrismaClient } from './postgres-prisma-client.js';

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
