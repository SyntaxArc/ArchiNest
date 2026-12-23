# @archinest/postgres-prisma

The Prisma implementation of ArchiNest's Postgres layer. Logics keep using `@Atomic()` from `@archinest/core`, errors are the core taxonomy, and search takes the same `SearchQuery` as `@archinest/postgres-typeorm`, so the two packages are interchangeable beneath a repository.

Transactions are `@nestjs-cls/transactional` with its Prisma adapter. Queries are Prisma. This package wires them, maps errors and adds the search helper.

## Install

```
npm install @archinest/postgres-prisma @prisma/client @prisma/adapter-pg pg
```

Peers: `@nestjs/common`, `@nestjs/core` 12, `@prisma/client` 7.10, `reflect-metadata`, `rxjs`. The generated client lives in your application, so this package never imports `@prisma/client`.

## Wiring

```ts
import { PrismaPg } from '@prisma/adapter-pg';
import { PostgresModule, buildPostgresUrl } from '@archinest/postgres-prisma';
import { PrismaClient } from './generated/client.js';

@Module({
  imports: [
    PostgresModule.forRootAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({
        client: new PrismaClient({ adapter: new PrismaPg({ connectionString: buildPostgresUrl(config.POSTGRES) }) }),
      }),
    }),
  ],
})
export class AppModule {}
```

`PostgresModule` is global and registers `ClsModule` with the transactional plugin. It exports `PostgresAdapter`, `AtomicRunner`, `PrismaService` and the `PrismaClientRef` token. `PostgresAdapter.client` is the open transaction client, or the plain client outside a transaction.

## Unit of work

`PostgresAtomicRunner` implements core's `AtomicRunner`. Nested `@Atomic()` calls join the open transaction, and all seven propagation modes map onto `@nestjs-cls/transactional`. Prisma errors that escape the unit of work are mapped with `mapPrismaError` before they leave. Domain errors and unrelated errors pass through untouched.

## Search

`searchPrisma(delegate, query, options)` runs a core `SearchQuery` on a Prisma model delegate and returns `{ items, totalCount, totalCountEstimated }`.

```ts
import { FilterOperationType, SortOrderType } from '@archinest/core';
import { searchPrisma } from '@archinest/postgres-prisma';

const page = await searchPrisma<Account>(
  this.postgres.client.account,
  {
    filters: [
      { field: 'email', operation: FilterOperationType.Contains, value: 'example' },
      { field: 'rank', operation: FilterOperationType.InList, value: [1, 2, 3] },
    ],
    sort: [{ column: 'createdAt', order: SortOrderType.Descending }],
    pagination: { page: 2, pageSize: 20 },
  },
  { where: { deletedAt: null } },
);
```

`options.where` is a Prisma `where` that is ANDed with the filters. This is how soft-deleted rows are hidden, since Prisma has no built-in soft delete. `options.maxItems` replaces the default limit of 10000.

| Operation | Prisma `where` |
| --- | --- |
| `Equal`, `NotEqual` | `{ f: v }`, `{ f: { not: v } }` |
| `LessThan`, `LessThanOrEqual`, `GreaterThan`, `GreaterThanOrEqual` | `lt`, `lte`, `gt`, `gte` |
| `InList`, `NotInList` | `in`, `notIn` |
| `IsNull`, `IsNotNull` | `{ f: null }`, `{ f: { not: null } }` |
| `Like` | case-sensitive `contains` |
| `ILike`, `Contains` | `contains` with `mode: 'insensitive'` |
| `StartsWith`, `EndsWith` | case-sensitive `startsWith`, `endsWith` |

Text values are escaped with core's `escapeLike`, because Prisma passes `%` and `_` through to `LIKE`. A filter value is never a Prisma operator object: a plain object value, and the field names `AND`, `OR` and `NOT`, are rejected as `InvalidArgumentError`. An unknown field or sort column is rejected by Prisma and mapped to `InvalidArgumentError`.

Sort becomes `orderBy: [{ column: 'asc' | 'desc' }]`. A paged query without a sort orders by `uuid` ascending so pages are stable. A delegate carries no model metadata, so the column defaults to ArchiNest's primary key name; a model keyed differently sets `fallbackSortColumn` in `PrismaSearchOptions` (for example `searchPrisma(prisma.item, query, { fallbackSortColumn: 'id' })`). An explicit sort always wins, and an unpaged query without a sort adds no `orderBy`. Pagination is 1-based and becomes `skip` and `take`; `page * pageSize` may not pass `maxItems`, and going past it raises `OutOfRangeError`.

With no pagination, or on page 1 when the page is short, the total is the number of rows returned and no count query runs. Otherwise `delegate.count({ where })` runs and the total is exact. With `countThreshold`, at most that many rows plus one are counted first. Above the threshold the total comes from the `estimate` function you pass, for example `() => postgres.estimateRows(sql)`, and `totalCountEstimated` is `true`; without `estimate` a full count runs. `countCache: { cache, model }` reuses totals between calls.

## Errors

`mapPrismaError(error)` returns a core `BaseError` with the original as `cause`. `target`, `modelName` and `field_name` from Prisma's `meta` go into `details`. With `@prisma/adapter-pg`, the constraint name, its `fields`, the `table` and the `column` found under `meta.driverAdapterError.cause` are copied too, under the same keys `mapTypeOrmError` uses (`constraint`, `table`, `column`, `fields`); query text and driver messages never do. `isPrismaError(error)` tells whether an error is one the mapper owns. Detection is by `name` and `code`, without importing `@prisma/client`. Both functions are exported because applications call `postgres.client` directly and need to map what escapes.

| Cause | Error |
| --- | --- |
| `P2002` unique, `P2003` foreign key | `DatabaseConstraintError` |
| `P2011` null constraint | `DatabaseIntegrityError` |
| `P2025` record not found | `NotFoundError` |
| `P2034` write conflict or deadlock | `DatabaseSerializationError` |
| `P1008` operation timed out | `DatabaseTimeoutError` |
| `P2024` pool timeout, `P1001`, `P1002`, `P1017`, `PrismaClientInitializationError` | `DatabaseConnectionError` |
| `PrismaClientValidationError` | `InvalidArgumentError` |
| Any other known request error carrying a driver adapter SQLSTATE | `classifySqlState` of that code: `23xxx`, `40001`, `40P01`, `55P03`, `57014`, `08xxx`, `22xxx` and the others core lists |
| Anything else from Prisma | `DatabaseQueryError` |

With `@prisma/adapter-pg`, Prisma 7.10 puts the SQLSTATE at `meta.driverAdapterError.cause.originalCode`. Raw queries (`$queryRaw`, `$executeRaw`) fail with `P2010`, so their classification comes from that code. The mapper falls back to `cause.code` when `originalCode` is missing.

## Source layout

```
src/
├── index.ts, postgres.module.ts
├── ports/       PrismaClientRef, PrismaClientLike
├── adapters/    PostgresAdapter, PostgresAtomicRunner, PrismaService, buildPostgresUrl, error mapper
└── search/      searchPrisma
```

Only `index.ts` is public; the package `exports` map has the single `.` entry. `buildPostgresUrl` is public API, so it sits in `adapters/` and not in an `internal/` folder.

## Tests

Unit tests run with `npm test`. The integration suite needs Postgres:

```
docker run -d --rm -p 54329:5432 -e POSTGRES_PASSWORD=pw -e POSTGRES_DB=archinest_test postgres:17-alpine
ARCHINEST_TEST_DATABASE_URL=postgresql://postgres:pw@localhost:54329/archinest_test npm run test:integration -- packages/postgres-prisma/test
```

It generates the fixture client, pushes the schema, and proves nested `@Atomic()` reuse and rollback, search against real rows (filters, sort, pagination, counts, text escaping, stable paging) and the error mapping for unique, foreign key, not found, raw query failures and errors escaping a unit of work.
