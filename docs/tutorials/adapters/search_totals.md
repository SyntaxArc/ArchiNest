---
title: Search Totals
description: How the TypeORM and Prisma search helpers count the total of a paginated search, and how to keep that count cheap on large tables.
---

# Search Totals

A search returns one page of rows and the total number of matching rows. Both SQL packages return the same
`SearchResult`: `items`, `totalCount` and `totalCountEstimated`. Counting a large table can cost more than reading
the page, so this page explains when a count runs and how to limit it.

| | TypeORM (`search`, `executeSearchQuery`) | Prisma (`searchPrisma`) |
| --- | --- | --- |
| Threshold | From the config section, or per call | From the config section, or per call |
| Planner estimate | PostgreSQL only | When you pass `estimate` |
| Count cache | From the config section or module options | From the global config, or when you pass `countCache` |

## When a count runs

No count query runs in two cases: the search has no pagination, or it asks for page 1 and gets fewer rows than the
page size. The total is then the number of rows returned. Otherwise the total is counted.

## Count threshold

With a threshold of `N`, the helper first counts at most `N + 1` matching rows. Up to `N` the total is exact. Above
it:

- if an estimate is available, that estimate is returned with `totalCountEstimated: true`, never lower than `N + 1`;
- otherwise a full count runs and the total is exact.

So only an estimate saves the full scan. On MySQL, SQLite and StarRocks every total is exact.

!!! note
    An estimate comes from table statistics. Keep autovacuum and `ANALYZE` healthy on PostgreSQL.

### TypeORM

The `POSTGRES`, `MYSQL`, `SQLITE` and `STARROCKS` sections have `COUNT_THRESHOLD`. Left unset, it follows
`PAGINATION.MAX_ITEMS`, `10000` by default: no page past that row can be requested. A module configured with a raw `dataSource` has no threshold unless you pass
`countThreshold`. A call can set its own.

```ts title="src/repositories/user.repository.ts"
import { Column, Entity } from 'typeorm';
import { SQLiteBaseEntity, TypeOrmAdapterPort } from '@archinest/sqlite';
import type { SearchResult } from '@archinest/core';

@Entity('users')
export class User extends SQLiteBaseEntity {
  @Column({ type: 'varchar' })
  name!: string;
}

export class UserRepository {
  constructor(private readonly database: TypeOrmAdapterPort) {}

  page(page: number): Promise<SearchResult<User>> {
    return this.database.search(User, { pagination: { page, pageSize: 2 } }, { countThreshold: 3 });
  }
}
```

SQLite has no estimate, so a total above the threshold is still exact.

```ts title="src/demo.ts"
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { SQLiteModule, TypeOrmAdapterPort } from '@archinest/sqlite';
import { User, UserRepository } from './repositories/user.repository.js';

const app = await Test.createTestingModule({ imports: [SQLiteModule.forTesting({ entities: [User] })] }).compile();
await app.init();
const database = app.get<TypeOrmAdapterPort>(TypeOrmAdapterPort);
await database.bulkCreate(['a', 'b', 'c', 'd', 'e'].map((name) => Object.assign(new User(), { name })));

const result = await new UserRepository(database).page(2);
console.log(result.totalCount, result.totalCountEstimated);

await app.close();
```

```text title="Output"
5 false
```

### Prisma

`searchPrisma` takes the threshold of the global `POSTGRES` section, or `countThreshold`. It has no built-in estimate, because a Prisma
delegate does not expose its SQL. Supply one with the `estimate` option, for example from
`PostgresAdapter.estimateRows`, and write the SQL to match the filters of the search.

```ts title="src/repositories/order.repository.ts"
import { searchPrisma, type PostgresAdapter } from '@archinest/postgres-prisma';
import type { SearchQuery, SearchResult } from '@archinest/core';
import type { Order, PrismaClient } from './generated/prisma/client.js';

export class OrderRepository {
  constructor(private readonly postgres: PostgresAdapter<PrismaClient>) {}

  page(query: Pick<SearchQuery, 'pagination'>): Promise<SearchResult<Order>> {
    return searchPrisma<Order>(this.postgres.client.order, query, {
      countThreshold: 10_000,
      estimate: () => this.postgres.estimateRows('SELECT uuid FROM orders'),
    });
  }
}
```

## Telling an estimate from an exact total

Check `totalCountEstimated`, and show an approximate total as such.

```ts
import type { SearchResult } from '@archinest/core';

export function totalLabel({ totalCount, totalCountEstimated }: SearchResult<unknown>): string {
  return totalCountEstimated ? `about ${totalCount}` : String(totalCount);
}

console.log(totalLabel({ items: [], totalCount: 52_000, totalCountEstimated: true }));
```

```text title="Output"
about 52000
```

## Count cache

With the cache on, a total is reused for the same query until it expires, so later pages do not count again. A total
can be stale for up to the TTL.

!!! warning
    The cache is kept in memory, per process and per database connection. Two replicas can report different totals.

For TypeORM, set the fields of the config section. They are off by default.

| Field | Default | Meaning |
| --- | --- | --- |
| `COUNT_CACHE__IS_ENABLED` | `false` | Turns the cache on |
| `COUNT_CACHE__TTL_SECONDS` | `60` | How long a total stays valid |
| `COUNT_CACHE__MAX_SIZE` | `1000` | Number of queries kept |

`searchPrisma` uses the same fields of the global `POSTGRES` section. To use a cache of your own, create a
`CountCache` once and pass it with the name of the model, which keeps the keys of different models apart.

```ts
import { CountCache, type SearchQuery } from '@archinest/core';
import { searchPrisma, type PrismaDelegateLike } from '@archinest/postgres-prisma';

const cache = new CountCache({ maxSize: 500, ttlSeconds: 30 });

export function cachedPage<T>(delegate: PrismaDelegateLike, model: string, query: SearchQuery) {
  return searchPrisma<T>(delegate, query, { countCache: { cache, model } });
}
```

## See also

- [PostgreSQL with Prisma](postgres_prisma.md) and [PostgreSQL with TypeORM](postgres_typeorm.md)
- [MySQL](mysql.md), [SQLite](sqlite.md) and [StarRocks](starrocks.md)
- [Base SQL API reference](../../api_reference/adapters/base.md)
- [Configuration](../config_management.md)
