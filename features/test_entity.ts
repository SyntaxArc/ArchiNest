import { TypeOrmDeletableEntity, TypeOrmUpdatableEntity } from '@archinest/postgres-typeorm';
import type { SearchQuery, SearchResult } from '@archinest/core';
import { Column, Entity, ManyToOne } from 'typeorm';

@Entity('bdd_accounts')
export class BddAccount extends TypeOrmDeletableEntity {
  @Column({ type: 'varchar', unique: true })
  email!: string;

  @Column({ type: 'int', default: 0 })
  rank!: number;

  @Column({ type: 'varchar', nullable: true })
  description!: string | null;
}

@Entity('bdd_posts')
export class BddPost extends TypeOrmUpdatableEntity {
  @Column({ type: 'varchar' })
  title!: string;

  @Column({ type: 'int', default: 1 })
  stars!: number;

  @ManyToOne(() => BddAccount, { nullable: true, onDelete: 'RESTRICT' })
  author!: BddAccount | null;
}

export function account(email: string, rank = 0, description: string | null = null): BddAccount {
  return Object.assign(new BddAccount(), { email, rank, description });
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
  readonly name: 'prisma' | 'typeorm';
  seed(rows: readonly SeedRow[]): Promise<void>;
  search(query: SearchQuery, settings?: SearchSettings): Promise<SearchResult<SearchRow>>;
  countQueries(): number;
  resetCountQueries(): void;
  field(logical: 'description' | 'rank' | 'email' | 'uuid'): string;
}

