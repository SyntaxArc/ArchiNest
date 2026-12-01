import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PrismaPg } from '@prisma/adapter-pg';
import { ContainerManager } from './test-containers.js';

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

type ClientConstructor = new (options: unknown) => BddPrismaClient;

const generatedClient = pathToFileURL(
  join(import.meta.dirname, '../../packages/postgres-prisma/test/fixtures/generated/client.ts'),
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
