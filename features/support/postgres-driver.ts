import { BddAccount, BddPost } from './postgres-typeorm-entities.js';
import type { PrismaHarness } from './postgres-prisma-app.js';
import type { TypeOrmHarness } from './postgres-typeorm-app.js';

export interface AccountView {
  uuid: string;
  email: string;
  rank: number;
}

export interface UnitOfWorkLike {
  readonly observed: boolean[];
  createAccount(email: string, rank?: number): Promise<AccountView>;
  createAndFail(email: string): Promise<void>;
  addTwo(fail: boolean): Promise<boolean>;
  nestedFailure(): Promise<void>;
  outerWithIndependent(): Promise<void>;
  outerWithSavepoint(): Promise<void>;
  multilevel(): Promise<void>;
  outerAroundMixedModes(): Promise<void>;
  needsTransaction(): Promise<void>;
  callForbidden(): Promise<void>;
  duplicate(email: string): Promise<void>;
  orphanPost(): Promise<void>;
  updateRank(uuid: string, rank: number): Promise<void>;
  createWithPosts(email: string, titles: string[]): Promise<AccountView>;
  createMixed(): Promise<void>;
  transactionIds(): Promise<[string, string]>;
  transactionIdsWithIndependent(): Promise<[string, string]>;
  observeTransaction(): Promise<void>;
  outside(): boolean;
}

export interface PostgresDriver {
  readonly name: 'prisma' | 'typeorm';
  readonly unitOfWork: UnitOfWorkLike;
  readonly inTransaction: boolean;
  addAccount(email: string, rank: number): Promise<AccountView>;
  accountCount(): Promise<number>;
  accountEmails(): Promise<string[]>;
  findAccount(uuid: string): Promise<AccountView | null>;
  postCount(authorUuid: string): Promise<number>;
  totalPostCount(): Promise<number>;
  extraEntityCount(): Promise<number>;
  ping(): Promise<void>;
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
