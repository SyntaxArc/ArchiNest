import { TypeOrmDeletableEntity, TypeOrmUpdatableEntity } from '@archinest/postgres-typeorm';
import { SQLiteDeletableEntity, SQLiteUpdatableEntity } from '@archinest/sqlite';
import type { SearchQuery, SearchResult } from '@archinest/core';
import { Column, Entity, ManyToOne } from 'typeorm';

type DeletableBase = typeof TypeOrmDeletableEntity;
type UpdatableBase = typeof TypeOrmUpdatableEntity;

function defineBddEntities(Deletable: DeletableBase, Updatable: UpdatableBase) {
  @Entity('bdd_accounts')
  class Account extends Deletable {
    @Column({ type: 'varchar', unique: true })
    email!: string;

    @Column({ type: 'int', default: 0 })
    rank!: number;

    @Column({ type: 'varchar', nullable: true })
    description!: string | null;
  }

  @Entity('bdd_posts')
  class Post extends Updatable {
    @Column({ type: 'varchar' })
    title!: string;

    @Column({ type: 'int', default: 1 })
    stars!: number;

    @ManyToOne(() => Account, { nullable: true, onDelete: 'RESTRICT' })
    author!: Account | null;
  }

  return { Account, Post };
}

export type BddEntities = ReturnType<typeof defineBddEntities>;
export type BddAccount = InstanceType<BddEntities['Account']>;
export type BddPost = InstanceType<BddEntities['Post']>;

export const postgresEntities = defineBddEntities(TypeOrmDeletableEntity, TypeOrmUpdatableEntity);
export const portableEntities = defineBddEntities(
  SQLiteDeletableEntity as unknown as DeletableBase,
  SQLiteUpdatableEntity as unknown as UpdatableBase,
);
export const BddAccount = postgresEntities.Account;
export const BddPost = postgresEntities.Post;

export function account(
  email: string,
  rank = 0,
  description: string | null = null,
  entities: BddEntities = postgresEntities,
): BddAccount {
  return Object.assign(new entities.Account(), { email, rank, description });
}

export interface AccountRow {
  uuid: string;
  email: string;
  rank: number;
  nickname: string | null;
}

export interface PostRow {
  uuid: string;
  title: string;
  authorUuid: string;
}

export interface ItemRow {
  id: number;
  name: string;
}

export interface DelegateOf<TRow, TCreate> {
  readonly fields: object;
  create(args: { data: TCreate }): Promise<TRow>;
  createMany(args: { data: TCreate[] }): Promise<unknown>;
  update(args: { where: { uuid: string }; data: Partial<TCreate> }): Promise<TRow>;
  findMany(args?: object): Promise<TRow[]>;
  findUnique(args: { where: { uuid: string } }): Promise<TRow | null>;
  count(args?: object): Promise<number>;
  deleteMany(): Promise<unknown>;
}

export interface BddPrismaClient {
  account: DelegateOf<AccountRow, { email: string; rank: number; nickname?: string | null }>;
  post: DelegateOf<PostRow, { title: string; authorUuid: string }>;
  item: {
    create(args: { data: { name: string } }): Promise<ItemRow>;
    count(): Promise<number>;
    deleteMany(): Promise<unknown>;
  };
  $queryRawUnsafe(query: string): Promise<unknown>;
  $connect(): Promise<void>;
  $disconnect(): Promise<void>;
  $transaction: (fn: (client: unknown) => Promise<unknown>, options?: unknown) => unknown;
}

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
  swallowedFailure(): Promise<void>;
  outerWithSavepointOption(): Promise<void>;
  serializableInside(): Promise<void>;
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
  readonly name: string;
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

export interface SeedRow {
  description: string | null;
  rank: number;
}

export interface SearchRow {
  uuid: string;
  email: string;
  rank: number;
  description: string | null;
}

export interface SearchSettings {
  countThreshold?: number;
  maxItems?: number;
  where?: object;
}

export interface SearchTarget {
  readonly name: string;
  seed(rows: readonly SeedRow[]): Promise<void>;
  search(query: SearchQuery, settings?: SearchSettings): Promise<SearchResult<SearchRow>>;
  countQueries(): number;
  countExplains(): number;
  resetCountQueries(): void;
  enableCountCache(ttlSeconds: number): void;
  field(logical: 'description' | 'rank' | 'email' | 'uuid'): string;
}

