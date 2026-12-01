import type { SearchQuery, SearchResult } from '@archinest/core';
import { searchPrisma } from '@archinest/postgres-prisma';
import type { PrismaHarness } from './postgres-prisma-app.js';
import type { TypeOrmHarness } from './postgres-typeorm-app.js';
import { BddAccount, account } from './postgres-typeorm-entities.js';
import { uniqueName } from './test-helpers.js';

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
