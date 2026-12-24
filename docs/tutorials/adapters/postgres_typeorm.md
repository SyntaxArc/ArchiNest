---
title: PostgreSQL with TypeORM
description: "Use the ArchiNest TypeORM module for PostgreSQL: entities, CRUD, transactions, search, migrations and tests."
---

# PostgreSQL with TypeORM

`@archinest/postgres-typeorm` wires TypeORM into NestJS. It provides transactions through `@Transactional()`, maps database
errors to the errors of `@archinest/core`, and adds CRUD and search helpers. To use Prisma instead, see
[PostgreSQL with Prisma](postgres_prisma.md). Both accept the same search query and raise the same errors.

## Installation

```bash
npm install @archinest/core @archinest/postgres-typeorm typeorm pg @nestjs/common @nestjs/core reflect-metadata rxjs
```

## Configuration

`BaseConfig.POSTGRES` holds the connection fields. For TypeORM, override it with `TypeOrmConfigSection`, which adds
the TypeORM fields. Environment variables are named `POSTGRES__FIELD`.

```bash
POSTGRES__HOST=localhost
POSTGRES__PORT=5432
POSTGRES__DATABASE=app
POSTGRES__USERNAME=app
POSTGRES__PASSWORD=change-me
POSTGRES__POOL_SIZE=20
```

| Field | Default | Meaning |
| --- | --- | --- |
| `HOST`, `PORT` | `localhost`, `5432` | Server |
| `USERNAME`, `PASSWORD`, `DATABASE` | `postgres`, empty, `app` | Credentials and database |
| `POOL_SIZE` | `10` | Connections in the pool |
| `SCHEMA` | `public` | PostgreSQL schema |
| `SSL_MODE` | `disable` | `disable`, `require`, `verify-ca` or `verify-full` |
| `SSL_ROOT_CERT`, `SSL_CERT`, `SSL_KEY` | empty | PEM file paths. Certificate and key go together |
| `APPLICATION_NAME` | empty | Shown in `pg_stat_activity` |
| `CONNECT_TIMEOUT_MS`, `IDLE_TIMEOUT_MS` | `0` | Pool timeouts, `0` keeps the driver default |
| `STATEMENT_TIMEOUT_MS`, `LOCK_TIMEOUT_MS` | `0` | Server side limits, off at `0` |
| `SLOW_QUERY_MS` | `0` | Log queries slower than this |
| `LOGGING`, `SYNCHRONIZE` | `false` | Query logging and schema sync |
| `MIGRATIONS_RUN`, `MIGRATIONS_TABLE` | `false`, `migrations` | Migrations at startup |

The count threshold and count cache fields are described in [Search Totals](search_totals.md).

!!! note
    `require` encrypts the connection without checking the server certificate. Use `verify-full` to check it.

## Module wiring

Entities extend a base class. `TypeOrmBaseEntity` gives `uuid` and `createdAt`, `TypeOrmUpdatableEntity` adds
`updatedAt`, and `TypeOrmDeletableEntity` adds `deletedAt` for soft delete. The database generates the UUID.

```ts title="src/models/entities/user.entity.ts"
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

The [architecture lint preset](../architecture_linting.md) allows only type imports from TypeORM in `models/`. If you use
it, describe the table with an `EntitySchema`, as in the
[Complete Example](../../getting-started/complete_user_example.md#entity).

```ts title="src/configs/app.config.ts"
import { BaseConfig, TypeOrmConfigSection, buildConfig } from '@archinest/core';

export class AppConfig extends BaseConfig {
  override POSTGRES = new TypeOrmConfigSection();
}

export const config = buildConfig(AppConfig);
```

```ts title="src/app.module.ts"
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@archinest/postgres-typeorm';
import { config } from './configs/app.config.js';
import { User } from './models/entities/user.entity.js';

@Module({
  imports: [TypeOrmModule.forRoot({ config: config.POSTGRES, entities: [User] })],
})
export class AppModule {}
```

The module is global and exports `TypeOrmAdapter`, `TypeOrmAdapterPort` and `TransactionRunner`. The connection is opened
before dependent providers are created. Call `app.enableShutdownHooks()`, or use `AppUtils.createHttpApp`, so that
it is closed on shutdown. `forRootAsync` takes `inject` and `useFactory`.

The `config` form also accepts `migrations`, `subscribers` and `overrides`, which are raw TypeORM PostgreSQL options
merged over the section. For another driver or full control, pass `dataSource` with `DataSourceOptions` or a
`DataSource`.

## Usage

### Create, read, update and delete

Repositories depend on `TypeOrmAdapterPort`. It works inside the open transaction when there is one.

```ts title="src/repositories/user/user.repository.ts"
import { Injectable } from '@nestjs/common';
import { FilterOperationType, SortOrderType, type SearchResult } from '@archinest/core';
import { TypeOrmAdapterPort } from '@archinest/postgres-typeorm';
import { User } from '../../models/entities/user.entity.js';

@Injectable()
export class UserRepository {
  constructor(private readonly database: TypeOrmAdapterPort) {}

  create(email: string): Promise<User> {
    return this.database.create(Object.assign(new User(), { email, rank: 0 }));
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

`create` and `bulkCreate` are plain inserts: a duplicate raises `DatabaseConstraintError` and never becomes an
update. `update` returns `null` when the row is missing, and refuses changes to `uuid`, `createdAt`, `updatedAt` and
`deletedAt`. `delete` and `bulkDelete` remove rows. `softDelete` and `restore` set and clear `deletedAt`, and reads
skip soft-deleted rows unless you pass `{ withDeleted: true }`.

### Transactions

Put `@Transactional()` on the logic method. A decorated method that calls another one joins the outer transaction, and only
the outermost method commits. Errors raised by your own code pass through unchanged.

```ts title="src/logics/user/user.logic.ts"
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

`@Transactional({ propagation: 'requires-new' })` opens an independent transaction and `nested` uses a savepoint. See
[Atomic transactions](../helpers/decorators.md#atomic).

### Search

`search` takes a `SearchQuery`, which is what `SearchInputDto` implements, so a controller can pass the request body
on. Field names are checked against the entity, and an unknown field raises `InvalidArgumentError`. Values are bound
parameters, and `%` and `_` in text operations match literally.

| `FilterOperationType` | Condition |
| --- | --- |
| `Equal`, `NotEqual` | `=`, `<>`; a `null` value becomes `IS NULL` or `IS NOT NULL` |
| `LessThan`, `LessThanOrEqual`, `GreaterThan`, `GreaterThanOrEqual` | `<`, `<=`, `>`, `>=` |
| `InList`, `NotInList` | `IN`, `NOT IN`; the value must be an array |
| `IsNull`, `IsNotNull` | `IS NULL`, `IS NOT NULL` |
| `Like` | Contains, case sensitive on PostgreSQL |
| `ILike`, `Contains` | Contains, case insensitive |
| `StartsWith`, `EndsWith` | Prefix or suffix, case sensitive on PostgreSQL |

Pages start at 1 and `page * pageSize` may not pass `PAGINATION.MAX_ITEMS` (`10000`), otherwise `OutOfRangeError` is
raised. A paged search without a sort orders by primary key. See [Search Totals](search_totals.md) for `totalCount`.

### Joins and raw SQL

For joins and aggregations inject `TypeOrmAdapter`, the class behind the port. `executeSearchQuery` applies filters,
sort and pagination to a query builder you built. Filters refer to fields of the main entity. `execute` and `scalars`
run SQL with bound parameters. Code that uses `manager` or `repository()` directly can be wrapped in `guard` to get
the mapped errors.

```ts title="src/repositories/user/user-report.repository.ts"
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
[Health Checks and Shutdown](../health_checks.md).

## Migrations

`createCliDataSource` builds a `DataSource` for the TypeORM CLI from the same section. It turns `synchronize` and
`migrationsRun` off, so the CLI changes the schema only when a command asks for it.

```ts title="src/configs/data-source.ts"
import { createCliDataSource } from '@archinest/postgres-typeorm';
import { config } from './app.config.js';

export default createCliDataSource({
  config: config.POSTGRES,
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

```ts title="src/migrate.ts"
import { hasPendingMigrations, runMigrations } from '@archinest/postgres-typeorm';
import dataSource from './configs/data-source.js';

if (await hasPendingMigrations(dataSource)) {
  console.log(await runMigrations(dataSource, 'each'));
}
```

## Named databases

Give a second connection a `name`. Inject its adapter with `getTypeOrmAdapterToken(name)` and pass the name to
`@Transactional()`.

```ts title="src/logics/report.logic.ts"
import { Inject, Injectable, Module } from '@nestjs/common';
import { Transactional, TypeOrmConfigSection } from '@archinest/core';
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
  imports: [TypeOrmModule.forRoot({ name: 'reporting', config: new TypeOrmConfigSection() })],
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
| Invalid or oversized data | `InvalidArgumentError` |
| Serialization failure | `DatabaseSerializationError` |
| Deadlock | `DatabaseDeadlockError` |
| Lock not available or statement timeout | `DatabaseTimeoutError` |
| Connection refused, pool timeout or server shutting down | `DatabaseConnectionError` |
| `findOneOrFail` finds nothing | `NotFoundError` |
| Anything else from TypeORM | `DatabaseQueryError` |

`DatabaseSerializationError` and `DatabaseDeadlockError` are marked `retryable`; retry the whole logic method.

## Testing

`InMemoryTypeOrmModule` provides `TypeOrmAdapterPort` and an `TransactionRunner` without a database. It keeps soft delete,
search and rollback. Register unique fields to test conflicts.

```ts title="src/demo.ts"
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { InMemoryTypeOrmAdapter, InMemoryTypeOrmModule } from '@archinest/postgres-typeorm';
import { UserLogic } from './logics/user/user.logic.js';
import { User } from './models/entities/user.entity.js';
import { UserRepository } from './repositories/user/user.repository.js';

const app = await Test.createTestingModule({
  imports: [InMemoryTypeOrmModule.forRoot()],
  providers: [UserLogic, UserRepository],
}).compile();
app.get(InMemoryTypeOrmAdapter).registerUnique(User, ['email']);
const logic = app.get(UserLogic);

const user = await logic.register('ada@example.com');
console.log((await logic.promote(user.uuid)).rank);

await logic.register('ada@example.com').catch((error: Error) => console.log(error.name));
console.log((await app.get(UserRepository).search('ADA', 1)).totalCount);

await app.close();
```

```text title="Output"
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

- [API reference](../../api_reference/adapters/postgres_typeorm.md)
- [PostgreSQL with Prisma](postgres_prisma.md)
- [Search Totals](search_totals.md)
- [Atomic transactions](../helpers/decorators.md#atomic)
- [Error Handling](../error_handling.md) and [Configuration](../config_management.md)
