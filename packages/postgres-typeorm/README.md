<!-- Generated from docs/tutorials/adapters/postgres_typeorm.md by "npm run docs:readmes". Edit that page instead. -->

# @archinest/postgres-typeorm

`@archinest/postgres-typeorm` wires TypeORM into NestJS. It provides transactions through `@Transactional()`, maps database
errors to the errors of `@archinest/core`, and adds CRUD and search helpers. To use Prisma instead, see
[PostgreSQL with Prisma](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/postgres_prisma/). Both accept the same search query and raise the same errors.

[Documentation](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/postgres_typeorm/) · [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/postgres_typeorm/) · [Changelog](https://syntaxarc.github.io/ArchiNest/community/changelog/) · [Issues](https://github.com/SyntaxArc/ArchiNest/issues)

Part of [ArchiNest](https://github.com/SyntaxArc/ArchiNest), a NestJS port of [ArchiPy](https://github.com/SyntaxArc/ArchiPy). Needs Node 22 or later and NestJS 12. The package is an ES module.

## Installation

```bash
npm install @archinest/core @archinest/postgres-typeorm typeorm pg @nestjs/common @nestjs/core reflect-metadata rxjs
```

## Configuration

The connection comes from the `POSTGRES` section of `BaseConfig`. Environment variables are named `POSTGRES__FIELD`.

```bash
POSTGRES__HOST=localhost
POSTGRES__DATABASE=app
POSTGRES__USERNAME=app
POSTGRES__PASSWORD=change-me
POSTGRES__POOL__SIZE=20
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
| `SLOW_QUERY_MS` | `0` | TypeORM: log queries slower than this |
| `ECHO` | `false` | Query logging |
| `SYNCHRONIZE`, `MIGRATIONS_RUN` | `false` | Schema sync and migrations at startup |
| `MIGRATIONS_TABLE` | `migrations` | Migrations table |
| `COUNT_THRESHOLD`, `COUNT_CACHE__*` | | See [Search Totals](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/search_totals/) |

> **Note**
>
> `require` encrypts the connection without checking the server certificate. Use `verify-full` to check it.

## Module wiring

Entities extend a base class. `TypeOrmBaseEntity` gives `uuid` and `createdAt`, `TypeOrmUpdatableEntity` adds
`updatedAt`, and `TypeOrmDeletableEntity` adds `deletedAt` for soft delete. The database generates the UUID.

`src/models/entities/user.entity.ts`

```ts
import 'reflect-metadata';
import { Column, Entity } from 'typeorm';
import { TypeOrmDeletableEntity } from '@archinest/postgres-typeorm';

@Entity('users')
export class User extends TypeOrmDeletableEntity {
  @Column({ type: 'varchar', unique: true })
  email!: string;

  @Column({ type: 'int', default: 0 })
  rank!: number;
}
```

The [architecture lint preset](https://syntaxarc.github.io/ArchiNest/tutorials/architecture_linting/) allows only type imports from TypeORM in `models/`. If you use
it, describe the table with an `EntitySchema`, as in the
[Complete Example](https://syntaxarc.github.io/ArchiNest/getting-started/complete_user_example/#entity).

`src/configs/app.config.ts`

```ts
import { BaseConfig } from '@archinest/core';

export class AppConfig extends BaseConfig {}
```

`src/app.module.ts`

```ts
import { Module } from '@nestjs/common';
import { ConfigModule } from '@archinest/core';
import { TypeOrmModule } from '@archinest/postgres-typeorm';
import { AppConfig } from './configs/app.config.js';
import { User } from './models/entities/user.entity.js';

@Module({
  imports: [ConfigModule.forRoot(AppConfig), TypeOrmModule.forRoot({ entities: [User] })],
})
export class AppModule {}
```

A plain `imports: [TypeOrmModule]` connects with the `POSTGRES` section and no entities. `forRoot` takes `entities`
and, when you want to override the global config, `config`. It also takes `migrations`, `subscribers` and `overrides`,
which are raw TypeORM PostgreSQL options merged over the section, and `countThreshold`, `countCache`, `maxItems` and
`isolationLevel`. For another driver or full control, pass `dataSource` with `DataSourceOptions` or a `DataSource`.
`forRootAsync` takes `inject` and `useFactory`.

The module is global and exports `TypeOrmAdapter`, `TypeOrmAdapterPort` and `TransactionRunner`. The connection is
opened before dependent providers are created. Call `app.enableShutdownHooks()`, or use `AppUtils.createHttpApp`, so
that it is closed on shutdown.

## Usage

### Create, read, update and delete

Repositories depend on `TypeOrmAdapterPort`. It works inside the open transaction when there is one.

`src/repositories/user/user.repository.ts`

```ts
import { Injectable } from '@nestjs/common';
import { FilterOperationType, SortOrderType, type SearchResult } from '@archinest/core';
import { TypeOrmAdapterPort } from '@archinest/postgres-typeorm';
import { User } from '../../models/entities/user.entity.js';

@Injectable()
export class UserRepository {
  constructor(private readonly database: TypeOrmAdapterPort) {}

  create(email: string): Promise<User> {
    return this.database.create(User, { email, rank: 0 });
  }

  findByUuid(uuid: string): Promise<User | null> {
    return this.database.getByUuid(User, uuid);
  }

  promote(uuid: string, rank: number): Promise<User | null> {
    return this.database.update(User, uuid, { rank });
  }

  remove(uuid: string): Promise<boolean> {
    return this.database.softDelete(User, uuid);
  }

  search(term: string, page: number): Promise<SearchResult<User>> {
    return this.database.search(User, {
      filters: [{ field: 'email', operation: FilterOperationType.Contains, value: term }],
      sort: [{ column: 'createdAt', order: SortOrderType.Descending }],
      pagination: { page, pageSize: 20 },
    });
  }
}
```

`create` and `bulkCreate` take the entity class and plain values, or entities you have built yourself. They are
plain inserts: a duplicate raises `DatabaseConstraintError` and never becomes an update. `update` returns `null` when the row is missing, and refuses changes to `uuid`, `createdAt`, `updatedAt` and
`deletedAt`. `delete` and `bulkDelete` remove rows. `softDelete` and `restore` set and clear `deletedAt`, and reads
skip soft-deleted rows unless you pass `{ withDeleted: true }`.

### Transactions

Put `@Transactional()` or `@PostgresTransactional()` on the logic method. A decorated method that calls another one
joins the outer transaction, and only the outermost method commits. Errors raised by your own code pass through
unchanged.

`src/logics/user/user.logic.ts`

```ts
import { Injectable } from '@nestjs/common';
import { Transactional, NotFoundError } from '@archinest/core';
import { User } from '../../models/entities/user.entity.js';
import { UserRepository } from '../../repositories/user/user.repository.js';

@Injectable()
export class UserLogic {
  constructor(private readonly users: UserRepository) {}

  @Transactional()
  async register(email: string): Promise<User> {
    return this.users.create(email);
  }

  @Transactional()
  async promote(uuid: string): Promise<User> {
    const user = await this.users.findByUuid(uuid);
    if (user === null) throw new NotFoundError({ uuid });
    return (await this.users.promote(uuid, user.rank + 1)) ?? user;
  }
}
```

When a nested call fails and the outer method catches the error, the transaction still rolls back and the outer call
throws that error. Use `savepoint: true` on the nested call to undo only its own writes. Transactions run at
`ISOLATION_LEVEL`. See [Transactions](https://syntaxarc.github.io/ArchiNest/tutorials/helpers/decorators/#transactions).

### Search

`search` takes a `SearchQuery`, which is what `SearchInputDto` implements, so a controller can pass the request body
on. Field names are checked against the entity, and an unknown field raises `InvalidArgumentError`. Values are bound
parameters, and `%` and `_` in text operations match literally.

| `FilterOperationType` | Condition |
| --- | --- |
| `Equal`, `NotEqual` | `=`, `<>` |
| `LessThan`, `LessThanOrEqual`, `GreaterThan`, `GreaterThanOrEqual` | `<`, `<=`, `>`, `>=` |
| `InList`, `NotInList` | `IN`, `NOT IN`; the value must be an array |
| `IsNull`, `IsNotNull` | `IS NULL`, `IS NOT NULL` |
| `Like`, `Contains` | Contains, case sensitive on PostgreSQL |
| `ILike` | Contains, case insensitive |
| `StartsWith`, `EndsWith` | Prefix or suffix, case sensitive on PostgreSQL |

A filter whose value is `null` or `undefined` is skipped, except for `IsNull` and `IsNotNull`. Text operations take a
string, number or date. A sort column may name a joined alias, as in `author.name`. A search without a sort returns
the newest rows first (`createdAt` descending); an entity without `createdAt` is ordered by primary key when paged.
Pages start at 1 and `page * pageSize` may not pass `PAGINATION.MAX_ITEMS` (`10000`), otherwise `OutOfRangeError` is
raised. See [Search Totals](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/search_totals/) for `totalCount`.

### Joins and raw SQL

For joins and aggregations inject `TypeOrmAdapter`, the class behind the port. `executeSearchQuery` applies filters,
sort and pagination to a query builder you built. Filters refer to fields of the main entity. `execute` and `scalars`
run SQL with bound parameters. Code that uses `manager` or `repository()` directly can be wrapped in `guard` to get
the mapped errors.

`src/repositories/user/user-report.repository.ts`

```ts
import { Injectable } from '@nestjs/common';
import type { SearchQuery, SearchResult } from '@archinest/core';
import { TypeOrmAdapter } from '@archinest/postgres-typeorm';
import { User } from '../../models/entities/user.entity.js';

@Injectable()
export class UserReportRepository {
  constructor(private readonly database: TypeOrmAdapter) {}

  ranked(query: SearchQuery): Promise<SearchResult<User>> {
    const builder = this.database.createQueryBuilder(User, 'user').where('user.rank > 0');
    return this.database.executeSearchQuery(builder, query);
  }

  async countByRank(rank: number): Promise<number> {
    const [count] = await this.database.scalars<string>('SELECT COUNT(*) FROM users WHERE rank = $1', [rank]);
    return Number(count);
  }
}
```

### Health

`check()` runs `SELECT 1` on its own connection and never throws. It resolves to
`{ database: { status: 'up', latencyMs } }`, or `status: 'down'` with a code. See
[Health Checks and Shutdown](https://syntaxarc.github.io/ArchiNest/tutorials/health_checks/).

## Migrations

`createCliDataSource` builds a `DataSource` for the TypeORM CLI from the same section. It turns `synchronize` and
`migrationsRun` off, so the CLI changes the schema only when a command asks for it.

`src/configs/data-source.ts`

```ts
import { createCliDataSource } from '@archinest/postgres-typeorm';
import { AppConfig } from './app.config.js';

export default createCliDataSource({
  config: AppConfig.load().POSTGRES,
  entities: ['dist/**/*.entity.js'],
  migrations: ['dist/migrations/*.js'],
});
```

```bash
npx tsc
npx typeorm migration:generate -d dist/configs/data-source.js src/migrations/Init
npx tsc
npx typeorm migration:run -d dist/configs/data-source.js
```

The same steps are available in code. `runMigrations` returns the names it applied, `hasPendingMigrations` reports
whether any are left, and `revertLastMigration` undoes one. They open and close the connection when it is not open.

`src/migrate.ts`

```ts
import { hasPendingMigrations, runMigrations } from '@archinest/postgres-typeorm';
import dataSource from './configs/data-source.js';

if (await hasPendingMigrations(dataSource)) {
  console.log(await runMigrations(dataSource, 'each'));
}
```

## Named databases

Give a second connection a `name`. Inject its adapter with `getTypeOrmAdapterToken(name)` and pass the name to
`@Transactional()`.

`src/logics/report.logic.ts`

```ts
import { Inject, Injectable, Module } from '@nestjs/common';
import { Transactional, PostgresConfigSection } from '@archinest/core';
import { TypeOrmAdapter, TypeOrmModule, getTypeOrmAdapterToken } from '@archinest/postgres-typeorm';

@Injectable()
export class ReportLogic {
  constructor(@Inject(getTypeOrmAdapterToken('reporting')) private readonly database: TypeOrmAdapter) {}

  @Transactional('reporting')
  refresh(): Promise<unknown> {
    return this.database.execute('REFRESH MATERIALIZED VIEW daily_totals');
  }
}

@Module({
  imports: [TypeOrmModule.forRoot({ name: 'reporting', config: new PostgresConfigSection() })],
  providers: [ReportLogic],
})
export class ReportModule {}
```

## Error handling

Every adapter method maps driver errors, and so does `@Transactional()` for errors that leave it, including constraint
violations found at commit. Constraint, table and column names go into `details`, row values never do.

| Cause | Error |
| --- | --- |
| Unique or foreign key violation | `DatabaseConstraintError` |
| Not null, check or exclusion violation | `DatabaseIntegrityError` |
| Invalid or oversized data | `DatabaseQueryError` |
| Serialization failure | `DatabaseSerializationError` |
| Deadlock | `DatabaseDeadlockError` |
| Lock not available, statement timeout or no free connection in time | `DatabaseTimeoutError` |
| Connection refused or lost, or server shutting down | `DatabaseConnectionError` |
| Too many connections, out of memory or disk full | `DatabaseResourceExhaustedError` |
| Unknown whether the statement completed | `DatabaseUnknownOutcomeError` |
| `findOneOrFail` finds nothing | `NotFoundError` |
| Anything else from TypeORM | `DatabaseQueryError` |

`DatabaseSerializationError` and `DatabaseDeadlockError` are marked `retryable`; retry the whole logic method. Each
driver error is logged once by the `DatabaseDriver` logger, with the statement only at debug level and its literals
removed.

## Testing

`TypeOrmModule.forTesting()` provides `TypeOrmAdapterPort` and a `TransactionRunner` without a database. It keeps soft
delete, search and rollback. Register unique fields to test conflicts.

`src/demo.ts`

```ts
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { InMemoryTypeOrmAdapter, TypeOrmModule } from '@archinest/postgres-typeorm';
import { UserLogic } from './logics/user/user.logic.js';
import { User } from './models/entities/user.entity.js';
import { UserRepository } from './repositories/user/user.repository.js';

const app = await Test.createTestingModule({
  imports: [TypeOrmModule.forTesting()],
  providers: [UserLogic, UserRepository],
}).compile();
app.get(InMemoryTypeOrmAdapter).registerUnique(User, ['email']);
const logic = app.get(UserLogic);

const user = await logic.register('ada@example.com');
console.log((await logic.promote(user.uuid)).rank);

await logic.register('ada@example.com').catch((error: Error) => console.log(error.name));
console.log((await app.get(UserRepository).search('ada', 1)).totalCount);

await app.close();
```

Output:

```text
1
DatabaseConstraintError
1
```

Column defaults are applied by the database, so set values such as `rank` in code when tests depend on them.
`setHealthy(false)` on the adapter makes `check()` report `down`.

The in-memory adapter runs no SQL: `execute` and `scalars` need an answer registered with `stubExecute`. Its search
does not reject unknown field names, and its `requires-new` does not survive a rollback of the outer unit. Test
repositories with joins or raw SQL against a real PostgreSQL server.

## See also

- [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/postgres_typeorm/)
- [PostgreSQL with Prisma](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/postgres_prisma/)
- [Search Totals](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/search_totals/)
- [Transactions](https://syntaxarc.github.io/ArchiNest/tutorials/helpers/decorators/#transactions)
- [Error Handling](https://syntaxarc.github.io/ArchiNest/tutorials/error_handling/) and [Configuration](https://syntaxarc.github.io/ArchiNest/tutorials/config_management/)

## License

[MIT](https://github.com/SyntaxArc/ArchiNest/blob/master/LICENSE)
