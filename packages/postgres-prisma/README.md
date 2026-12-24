<!-- Generated from docs/tutorials/adapters/postgres_prisma.md by "npm run docs:readmes". Edit that page instead. -->

# @archinest/postgres-prisma

`@archinest/postgres-prisma` wires a Prisma client into NestJS. It provides transactions through `@Transactional()`, maps
Prisma errors to the errors of `@archinest/core`, and adds a search helper. Queries stay plain Prisma. The client is
generated in your application, so the package never imports `@prisma/client`. To use TypeORM instead, see
[PostgreSQL with TypeORM](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/postgres_typeorm/).

[Documentation](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/postgres_prisma/) · [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/postgres_prisma/) · [Changelog](https://syntaxarc.github.io/ArchiNest/community/changelog/) · [Issues](https://github.com/SyntaxArc/ArchiNest/issues)

Part of [ArchiNest](https://github.com/SyntaxArc/ArchiNest), a NestJS port of [ArchiPy](https://github.com/SyntaxArc/ArchiPy). Needs Node 22 or later and NestJS 12. The package is an ES module.

## Installation

```bash
npm install @archinest/core @archinest/postgres-prisma @prisma/client @prisma/adapter-pg pg @nestjs/common @nestjs/core reflect-metadata rxjs
npm install --save-dev prisma
```

`@prisma/client` 7.10 or a later 7.x is required.

## Configuration

The connection comes from the `POSTGRES` section, with environment names `POSTGRES__FIELD`.

```bash
POSTGRES__HOST=localhost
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

`buildPostgresPoolConfig` turns the section into the options of the `pg` pool, including every field above.
`buildPostgresUrl` builds only a connection string from host, port, user, password and database, so TLS and timeouts
are not part of it.

## Schema

Define the models in your Prisma schema and run `prisma generate`. `prismaEntityModel` prints a model with the
ArchiNest columns (`uuid`, `createdAt` and, on request, `updatedAt`, `deletedAt` and others) to paste into it.

```ts
import { prismaEntityModel } from '@archinest/postgres-prisma';

console.log(prismaEntityModel('Account', { deletable: true, fields: ['email String @unique'] }));
```

Output:

```text
model Account {
  uuid String @id @default(uuid()) @db.Uuid
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @default(now()) @updatedAt @db.Timestamptz(6)
  deletedAt DateTime? @db.Timestamptz(6)
  email String @unique
}
```

Migrations are Prisma's own: `prisma migrate dev` while developing and `prisma migrate deploy` in production.

The examples below use a schema with a `User` model (`uuid`, unique `email` and `username`, timestamps and
`isDeleted`).

## Module wiring

Pass the generated client class to `PostgresModule`. The module builds the client with the `pg` driver adapter and a
pool from the `POSTGRES` section.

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

`client` also accepts a factory, `(adapter) => new PrismaClient({ adapter, log: ['warn'] })`, or a client you built
yourself, which keeps its own pool settings. `config` overrides the global section, and `isolationLevel`,
`countThreshold`, `countCache` and `maxItems` override what comes from it. `forRootAsync` takes `inject` and
`useFactory`.

The module is global and exports `PostgresAdapter` and `TransactionRunner`. It connects the client at startup and
disconnects it on shutdown, which needs `app.enableShutdownHooks()` or `AppUtils.createHttpApp`.

## Usage

### Create, read, update and delete

Inject `PostgresAdapter` into a repository. Its `client` is the open transaction client inside `@Transactional()`, and the
plain client otherwise, so always go through it. Wrap calls in `mapPrismaError` when a caller outside a transaction
must see ArchiNest errors.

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

Put `@Transactional()` or `@PostgresTransactional()` on the logic method. Nested calls join the open transaction, and
only the outermost one commits. Prisma errors that leave the method are mapped.

`src/logics/user/user.logic.ts`

```ts
import { Injectable } from '@nestjs/common';
import { Transactional, NotFoundError } from '@archinest/core';
import { UserRepository } from '../../repositories/user/user.repository.js';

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

When a nested call fails and the outer method catches the error, the transaction still rolls back and the outer call
throws that error. Use `savepoint: true` on the nested call to undo only its own writes. Transactions run at
`ISOLATION_LEVEL`. See [Transactions](https://syntaxarc.github.io/ArchiNest/tutorials/helpers/decorators/#transactions).

### Search

`searchPrisma` runs a `SearchQuery` on a model delegate. `where` is added to the filters.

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

| `FilterOperationType` | Prisma condition |
| --- | --- |
| `Equal`, `NotEqual` | equality, `not` |
| `LessThan`, `LessThanOrEqual`, `GreaterThan`, `GreaterThanOrEqual` | `lt`, `lte`, `gt`, `gte` |
| `InList`, `NotInList` | `in`, `notIn` |
| `IsNull`, `IsNotNull` | `null`, `not: null` |
| `Like`, `Contains` | `contains`, case sensitive |
| `ILike` | `contains`, case insensitive |
| `StartsWith`, `EndsWith` | `startsWith`, `endsWith`, case sensitive |

A filter whose value is `null` or `undefined` is skipped, except for `IsNull` and `IsNotNull`. A plain object as a
filter value and the field names `AND`, `OR` and `NOT` are rejected, so request data cannot become a Prisma operator.
A sort column may name a relation, as in `author.name`. A search without a sort returns the newest rows first when the
model has `createdAt`; otherwise a paged search orders by `uuid`, or by `fallbackSortColumn`. `page * pageSize` may
not pass `maxItems`, which defaults to `PAGINATION.MAX_ITEMS` (`10000`). See [Search Totals](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/search_totals/) for the
total.

### Raw SQL

`execute` and `scalars` run parameterised SQL in the current transaction. `explain` returns the query plan and
`estimateRows` the planner's row estimate.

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

## Error handling

| Cause | Error |
| --- | --- |
| Unique (`P2002`) or foreign key (`P2003`) violation | `DatabaseConstraintError` |
| Null constraint (`P2011`) | `DatabaseIntegrityError` |
| Record not found (`P2025`) | `NotFoundError` |
| Write conflict (`P2034`) | `DatabaseSerializationError`, or `DatabaseDeadlockError` for a deadlock |
| Operation timeout (`P1008`) or no free connection in time (`P2024`) | `DatabaseTimeoutError` |
| Transaction API failure (`P2028`) | `DatabaseTransactionError` |
| Server unreachable | `DatabaseConnectionError` |
| Invalid query arguments, such as an unknown field | `InvalidArgumentError` |
| Other request errors | Classified by the SQLSTATE of the database, else `DatabaseQueryError` |

`isPrismaError` tells whether an error is one the mapper handles.

## Testing

Replace the repository to test a logic without a database. `@Transactional()` needs a `TransactionRunner`, and one that only
calls the work is enough.

`src/demo.ts`

```ts
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { TransactionRunner } from '@archinest/core';
import { UserLogic } from './logics/user/user.logic.js';
import { UserRepository } from './repositories/user/user.repository.js';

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

Output:

```text
NotFoundError
```

`searchPrisma` accepts any object with `findMany` and `count`, so a repository test can pass a stub delegate.
Rollback, constraints and raw SQL need a real PostgreSQL server.

## See also

- [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/postgres_prisma/)
- [PostgreSQL with TypeORM](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/postgres_typeorm/)
- [Search Totals](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/search_totals/)
- [Transactions](https://syntaxarc.github.io/ArchiNest/tutorials/helpers/decorators/#transactions)
- [Error Handling](https://syntaxarc.github.io/ArchiNest/tutorials/error_handling/) and [Configuration](https://syntaxarc.github.io/ArchiNest/tutorials/config_management/)

## License

[MIT](https://github.com/SyntaxArc/ArchiNest/blob/master/LICENSE)
