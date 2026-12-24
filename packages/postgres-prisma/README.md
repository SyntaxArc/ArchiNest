# @archinest/postgres-prisma

Prisma for NestJS on PostgreSQL: transactions through `@Transactional()`, Prisma errors mapped to the errors of `@archinest/core`, and a search helper. Queries stay plain Prisma. The client is generated in your application, so the package never imports `@prisma/client`. [`@archinest/postgres-typeorm`](https://www.npmjs.com/package/@archinest/postgres-typeorm) is the TypeORM alternative. Both accept the same search query and raise the same errors.

[Documentation](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/postgres_prisma/) · [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/postgres_prisma/) · [Changelog](https://syntaxarc.github.io/ArchiNest/community/changelog/) · [Issues](https://github.com/SyntaxArc/ArchiNest/issues)

Part of [ArchiNest](https://github.com/SyntaxArc/ArchiNest), a NestJS port of [ArchiPy](https://github.com/SyntaxArc/ArchiPy). Needs Node 22 or later and NestJS 12. The package is an ES module.

## Installation

```bash
npm install @archinest/core @archinest/postgres-prisma @prisma/client @prisma/adapter-pg pg @nestjs/common @nestjs/core reflect-metadata rxjs
npm install --save-dev prisma
```

`@prisma/client` 7.10 or a later 7.x is required.

## Configuration

The connection comes from the `POSTGRES` section of `BaseConfig`. Environment variables are named `POSTGRES__FIELD`.

```bash
POSTGRES__HOST=db.example.com
POSTGRES__DATABASE=app
POSTGRES__USERNAME=app
POSTGRES__PASSWORD=change-me
POSTGRES__SSL_MODE=verify-full
```

| Field | Default | Meaning |
| --- | --- | --- |
| `HOST`, `PORT` | `localhost`, `5432` | Server |
| `USERNAME`, `PASSWORD`, `DATABASE` | `postgres`, empty, `app` | Credentials and database |
| `POSTGRES_DSN` | empty | A connection URL that fills the fields above that are not set |
| `POOL__SIZE`, `POOL__MAX_OVERFLOW` | `20`, `1` | Their sum is the most connections the pool opens |
| `POOL__TIMEOUT` | `30` | Seconds to wait for a connection |
| `POOL__RECYCLE_SECONDS` | `600` | Longest life of a connection in seconds, `0` for no limit |
| `ISOLATION_LEVEL` | `REPEATABLE READ` | Isolation level of transactions |
| `SCHEMA` | `public` | PostgreSQL schema |
| `SSL_MODE` | `disable` | `disable`, `require`, `verify-ca` or `verify-full` |
| `SSL_ROOT_CERT`, `SSL_CERT`, `SSL_KEY` | empty | PEM file paths. Certificate and key go together |
| `APPLICATION_NAME` | empty | Shown in `pg_stat_activity` |
| `CONNECT_TIMEOUT` | unset | Seconds to open a connection |
| `IDLE_TIMEOUT_MS` | unset | Close a connection that is idle this long |
| `STATEMENT_TIMEOUT_MS`, `LOCK_TIMEOUT_MS` | unset | Server side limits |
| `ECHO` | `false` | Query logging |
| `COUNT_THRESHOLD`, `COUNT_CACHE__*` | | See [Search Totals](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/search_totals/) |

`buildPostgresPoolConfig` turns the section into the options of the `pg` pool, including every field above. `buildPostgresUrl` builds only a connection string from host, port, user, password and database, so TLS and timeouts are not part of it.

## Schema

Define the models in your Prisma schema and run `prisma generate`. The examples below use this model:

```prisma
generator client {
  provider            = "prisma-client"
  output              = "../src/generated/prisma"
  moduleFormat        = "esm"
  importFileExtension = "js"
}

datasource db {
  provider = "postgresql"
}

model User {
  uuid      String   @id @default(uuid()) @db.Uuid
  email     String   @unique
  username  String   @unique
  createdAt DateTime @default(now()) @map("created_at")
  updatedAt DateTime @updatedAt @map("updated_at")
  isDeleted Boolean  @default(false) @map("is_deleted")

  @@map("users")
}
```

Migrations are Prisma's own: `prisma migrate dev` while developing and `prisma migrate deploy` in production.

`prismaEntityModel` returns a model with the ArchiNest columns to paste into a schema:

```ts
import { prismaEntityModel } from '@archinest/postgres-prisma';

console.log(prismaEntityModel('Account', { deletable: true, fields: ['email String @unique'] }));
```

It prints:

```prisma
model Account {
  uuid String @id @default(uuid()) @db.Uuid
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @default(now()) @updatedAt @db.Timestamptz(6)
  deletedAt DateTime? @db.Timestamptz(6)
  email String @unique
}
```

The other options are `updatable`, `archivable`, `admin` and `manager`.

## Module wiring

Pass the generated client class to `PostgresModule`. The module builds the client with the `pg` driver adapter and a pool from the `POSTGRES` section. Change the client import to where your generator writes it.

`src/app.module.ts`

```ts
import { Module } from '@nestjs/common';
import { BaseConfig, ConfigModule } from '@archinest/core';
import { PostgresModule } from '@archinest/postgres-prisma';
import { PrismaClient } from './generated/prisma/client.js';

export class AppConfig extends BaseConfig {}

@Module({
  imports: [ConfigModule.forRoot(AppConfig), PostgresModule.forRoot({ client: PrismaClient })],
})
export class AppModule {}
```

`client` also accepts a factory, `(adapter) => new PrismaClient({ adapter, log: ['warn'] })`, or a client you built yourself, which keeps its own pool settings. `config` overrides the global section, and `isolationLevel`, `countThreshold`, `countCache` and `maxItems` override what comes from it. `forRootAsync` takes `inject` and a `useFactory`.

The module is global and registers `ClsModule` with the transactional plugin. It exports `PostgresAdapter`, `TransactionRunner`, `PrismaService` and the `PrismaClientRef` token. It calls `$connect()` on the client at startup and `$disconnect()` on shutdown, which needs `app.enableShutdownHooks()` or `AppUtils.createHttpApp`.

For a second database, pass `name`, inject the adapter with `getPostgresAdapterToken(name)` and use `@Transactional(name)`.

### Connection check

To verify that the server answers, run a query. `execute` and `scalars` throw mapped errors.

```ts
import { Injectable } from '@nestjs/common';
import { PostgresAdapter } from '@archinest/postgres-prisma';

@Injectable()
export class DatabaseCheck {
  constructor(private readonly postgres: PostgresAdapter) {}

  async isUp(): Promise<boolean> {
    try {
      await this.postgres.execute('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }
}
```

## Usage

### Create, read, update and delete

Inject `PostgresAdapter` into a repository. Its `client` is the open transaction client inside `@Transactional()`, and the plain client otherwise, so always go through it. Wrap calls in `mapPrismaError` when a caller outside a transaction must see ArchiNest errors.

`src/repositories/user/user.repository.ts`

```ts
import { Injectable } from '@nestjs/common';
import { PostgresAdapter, mapPrismaError } from '@archinest/postgres-prisma';
import type { PrismaClient, User } from '../../generated/prisma/client.js';

@Injectable()
export class UserRepository {
  constructor(private readonly postgres: PostgresAdapter<PrismaClient>) {}

  async create(email: string, username: string): Promise<User> {
    try {
      return await this.postgres.client.user.create({ data: { email, username } });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  findByUuid(uuid: string): Promise<User | null> {
    return this.postgres.client.user.findFirst({ where: { uuid, isDeleted: false } });
  }

  async softDelete(uuid: string): Promise<void> {
    await this.postgres.client.user.update({ where: { uuid }, data: { isDeleted: true } });
  }
}
```

Prisma has no soft delete of its own, so the repository filters deleted rows.

### Transactions

Put `@Transactional()` or `@PostgresTransactional()` on the logic method.

`src/logics/user/user.logic.ts`

```ts
import { Injectable } from '@nestjs/common';
import { Transactional, NotFoundError } from '@archinest/core';

@Injectable()
export class UserLogic {
  constructor(private readonly users: UserRepository) {}

  @Transactional()
  async remove(uuid: string): Promise<void> {
    if ((await this.users.findByUuid(uuid)) === null) throw new NotFoundError({ uuid });
    await this.users.softDelete(uuid);
  }
}
```

Nested calls join the open transaction, and only the outermost one commits. When a nested call fails and the outer method catches the error, the transaction still rolls back and the outer call throws that error; use `savepoint: true` on the nested call to undo only its own writes. Transactions run at `POSTGRES__ISOLATION_LEVEL` (`REPEATABLE READ`). `requires-new` opens an independent transaction and `nested` uses a savepoint. Prisma errors that leave the method are mapped. Other errors pass through unchanged.

### Search

`searchPrisma(delegate, query, options)` runs a core `SearchQuery` on a model delegate and returns `{ items, totalCount, totalCountEstimated }`.

`src/repositories/user/user-search.repository.ts`

```ts
import { Injectable } from '@nestjs/common';
import { FilterOperationType, SortOrderType, type SearchResult } from '@archinest/core';
import { PostgresAdapter, searchPrisma } from '@archinest/postgres-prisma';
import type { PrismaClient, User } from '../../generated/prisma/client.js';

@Injectable()
export class UserSearchRepository {
  constructor(private readonly postgres: PostgresAdapter<PrismaClient>) {}

  byName(term: string, page: number): Promise<SearchResult<User>> {
    return searchPrisma<User>(
      this.postgres.client.user,
      {
        filters: [{ field: 'username', operation: FilterOperationType.Contains, value: term }],
        sort: [{ column: 'createdAt', order: SortOrderType.Descending }],
        pagination: { page, pageSize: 20 },
      },
      { where: { isDeleted: false } },
    );
  }
}
```

| Option | Meaning |
| --- | --- |
| `where` | A Prisma `where` that is ANDed with the filters, for example to hide soft-deleted rows |
| `maxItems` | Replaces the default limit of `PAGINATION.MAX_ITEMS` (`10000`) |
| `fallbackSortColumn` | Sort column of a paged query without a sort, instead of the default below |
| `countThreshold`, `estimate` | Bounded count, see below |
| `countCache` | `{ cache, model }`: reuses totals between calls, `false` turns the cache off |

| `FilterOperationType` | Prisma `where` |
| --- | --- |
| `Equal`, `NotEqual` | `{ f: v }`, `{ f: { not: v } }` |
| `LessThan`, `LessThanOrEqual`, `GreaterThan`, `GreaterThanOrEqual` | `lt`, `lte`, `gt`, `gte` |
| `InList`, `NotInList` | `in`, `notIn` |
| `IsNull`, `IsNotNull` | `{ f: null }`, `{ f: { not: null } }` |
| `Like`, `Contains` | `contains`, case sensitive |
| `ILike` | `contains` with `mode: 'insensitive'` |
| `StartsWith`, `EndsWith` | `startsWith`, `endsWith`, case sensitive |

- `%`, `_` and `\` in text values match literally.
- A plain object as a filter value, and the field names `AND`, `OR` and `NOT`, raise `InvalidArgumentError`, so request data cannot become a Prisma operator.
- An unknown field or sort column is rejected by Prisma and mapped to `InvalidArgumentError`.
- Pages start at 1 and `page * pageSize` may not pass `maxItems`, otherwise `OutOfRangeError` is raised.
- A filter whose value is `null` or `undefined` is skipped, except for `IsNull` and `IsNotNull`.
- A sort you pass always wins. Without one, a model with `createdAt` returns the newest rows first; a paged query on another model orders by `uuid`.

With no pagination, or on page 1 when the page is short, the total is the number of rows returned and no count query runs. Otherwise `delegate.count` runs and the total is exact. With `countThreshold`, at most that many rows plus one are counted first. Above the threshold the total comes from the `estimate` function you pass and `totalCountEstimated` is `true`. Without `estimate`, a full count runs.

```ts
import { CountCache, type SearchQuery, type SearchResult } from '@archinest/core';
import { searchPrisma, type PostgresAdapter } from '@archinest/postgres-prisma';
import type { PrismaClient, User } from './generated/prisma/client.js';

const cache = new CountCache({ maxSize: 500, ttlSeconds: 30 });

export function userPage(postgres: PostgresAdapter<PrismaClient>, query: SearchQuery): Promise<SearchResult<User>> {
  return searchPrisma<User>(postgres.client.user, query, {
    countThreshold: 10_000,
    estimate: () => postgres.estimateRows('SELECT uuid FROM users'),
    countCache: { cache, model: 'User' },
  });
}
```

Write the SQL of `estimate` to match the filters of the search. The cache is kept in memory per process, and a total can be stale for up to the TTL.

### Raw SQL

`execute` and `scalars` run parameterised SQL in the current transaction. `explain` returns the query plan and `estimateRows` the planner's row estimate.

`src/repositories/user/user-report.repository.ts`

```ts
import { Injectable } from '@nestjs/common';
import { PostgresAdapter } from '@archinest/postgres-prisma';

@Injectable()
export class UserReportRepository {
  constructor(private readonly postgres: PostgresAdapter) {}

  async recentCount(): Promise<number> {
    const [count] = await this.postgres.scalars<bigint>(
      "SELECT COUNT(*) FROM users WHERE created_at > NOW() - INTERVAL '30 days'",
    );
    return Number(count);
  }
}
```

## Errors

`mapPrismaError(error)` returns a core `BaseError` with the original as `cause`. `isPrismaError(error)` tells whether an error is one the mapper handles. Detection is by `name` and `code`.

| Cause | Error |
| --- | --- |
| `P2002` unique, `P2003` foreign key | `DatabaseConstraintError` |
| `P2011` null constraint | `DatabaseIntegrityError` |
| `P2025` record not found | `NotFoundError` |
| `P2034` write conflict | `DatabaseSerializationError`, or `DatabaseDeadlockError` for a deadlock |
| `P1008` operation timed out, `P2024` no free connection in time | `DatabaseTimeoutError` |
| `P2028` transaction API failure | `DatabaseTransactionError` |
| `P1001`, `P1002`, `P1017`, `PrismaClientInitializationError` | `DatabaseConnectionError` |
| `PrismaClientValidationError`, such as an unknown field | `InvalidArgumentError` |
| Other request errors that carry a SQLSTATE from the driver adapter, including raw query failures (`P2010`) | By SQLSTATE: `23xxx`, `40001`, `40P01`, `55P03`, `57014`, `08xxx`, `22xxx` and the others core knows |
| Anything else from Prisma | `DatabaseQueryError` |

`target`, `modelName` and `field_name` from Prisma's `meta` go into `details`. With `@prisma/adapter-pg`, so do `constraint`, `fields`, `table` and `column`, under the same keys `mapTypeOrmError` uses. Query text and driver messages never do.

## Testing

Replace the repository to test a logic without a database. `@Transactional()` needs a `TransactionRunner`, and one that only calls the work is enough. Install `@nestjs/testing` as a development dependency.

```ts
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { TransactionRunner } from '@archinest/core';

const app = await Test.createTestingModule({
  providers: [
    UserLogic,
    { provide: UserRepository, useValue: { findByUuid: async () => null } },
    { provide: TransactionRunner, useValue: { run: (work: () => Promise<unknown>) => work() } },
  ],
}).compile();

await app.get(UserLogic).remove('missing').catch((error: Error) => console.log(error.name));
await app.close();
```

This prints `NotFoundError`.

`searchPrisma` accepts any object with `findMany` and `count`, so a repository test can pass a stub delegate. Rollback, constraints and raw SQL need a real PostgreSQL server.

## License

[MIT](https://github.com/SyntaxArc/ArchiNest/blob/master/LICENSE)
