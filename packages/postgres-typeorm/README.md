# @archinest/postgres-typeorm

TypeORM for NestJS on PostgreSQL: transactions through `@Transactional()`, database errors mapped to the errors of `@archinest/core`, CRUD and search helpers, migration helpers and an in-memory replacement for tests. Transactions are `@nestjs-cls/transactional` with its TypeORM adapter, and queries are plain TypeORM. [`@archinest/postgres-prisma`](https://www.npmjs.com/package/@archinest/postgres-prisma) is the Prisma alternative. Both accept the same search query and raise the same errors.

[Documentation](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/postgres_typeorm/) · [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/postgres_typeorm/) · [Changelog](https://syntaxarc.github.io/ArchiNest/community/changelog/) · [Issues](https://github.com/SyntaxArc/ArchiNest/issues)

Part of [ArchiNest](https://github.com/SyntaxArc/ArchiNest), a NestJS port of [ArchiPy](https://github.com/SyntaxArc/ArchiPy). Needs Node 22 or later and NestJS 12. The package is an ES module.

## Installation

```bash
npm install @archinest/core @archinest/postgres-typeorm typeorm pg @nestjs/common @nestjs/core reflect-metadata rxjs
```

TypeORM 1.1 or a later 1.x is required.

## Configuration

`BaseConfig.POSTGRES` holds the connection fields. For TypeORM, override it with `TypeOrmConfigSection` from `@archinest/core`, which adds the TypeORM fields. Environment variables are named `POSTGRES__FIELD`.

```bash
POSTGRES__HOST=db.example.com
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
| `STATEMENT_TIMEOUT_MS`, `LOCK_TIMEOUT_MS` | `0` | Session `statement_timeout` and `lock_timeout`, off at `0` |
| `SLOW_QUERY_MS` | `0` | TypeORM `maxQueryExecutionTime`, off at `0` |
| `LOGGING` | `false` | TypeORM query logging |
| `SYNCHRONIZE` | `false` | Schema sync. Keep off outside tests |
| `MIGRATIONS_RUN` | `false` | Run pending migrations at startup |
| `MIGRATIONS_TABLE` | `migrations` | Migrations table |
| `COUNT_THRESHOLD` | `10000` | See [Search](#search). When unset, `buildConfig` fills it with `PAGINATION.MAX_ITEMS` |
| `COUNT_CACHE_IS_ENABLED` | `false` | Reuse search totals, kept in memory per process |
| `COUNT_CACHE_TTL_SECONDS` | `60` | How long a cached total stays valid |
| `COUNT_CACHE_MAX_SIZE` | `1000` | Number of queries kept |

`require` encrypts the connection without checking the server certificate. Use `verify-full` to check it.

## Module wiring

Entities extend a base class:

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

`src/configs/app.config.ts`

```ts
import { BaseConfig, TypeOrmConfigSection, buildConfig } from '@archinest/core';

export class AppConfig extends BaseConfig {
  override POSTGRES = new TypeOrmConfigSection();
}

export const config = buildConfig(AppConfig);
```

`src/app.module.ts`

```ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@archinest/postgres-typeorm';

@Module({
  imports: [TypeOrmModule.forRoot({ config: config.POSTGRES, entities: [User] })],
})
export class AppModule {}
```

`forRootAsync` takes `inject` and `useFactory`.

The module is global. It exports `TypeOrmAdapter`, `TypeOrmAdapterPort`, `TransactionRunner`, `TypeOrmService` and the `DataSource` class token. The data source is initialized before dependent providers are created and destroyed on application shutdown. Call `app.enableShutdownHooks()`, or use `AppUtils.createHttpApp`, so that shutdown closes it.

The module registers `ClsModule` with the transactional plugin, so an application with its own `ClsModule.forRoot` must reuse that plugin instead of registering two.

### Module options

| Option | Meaning |
| --- | --- |
| `config` | The configuration section. Any object with `HOST`, `PORT`, `USERNAME`, `PASSWORD`, `DATABASE` and `POOL_SIZE` works |
| `entities`, `migrations`, `subscribers` | Passed to TypeORM, with `config` |
| `overrides` | Raw TypeORM PostgreSQL options merged over the section, for example a naming strategy |
| `dataSource` | Used instead of `config`: any TypeORM `DataSourceOptions` or a `DataSource` instance |
| `isolationLevel` | Default transaction isolation. Not allowed with a `DataSource` instance |
| `countThreshold`, `maxItems`, `countCache` | Search limits and total caching |
| `name` | Name of an additional database |

### Entity base classes

`TypeOrmBaseEntity`, `TypeOrmUpdatableEntity` and `TypeOrmDeletableEntity` extend core's `BaseEntity`, `UpdatableEntity` and `DeletableEntity`, so `instanceof` and `isDeleted` work.

| Column | Decorator | In |
| --- | --- | --- |
| `uuid` | `@PrimaryGeneratedColumn('uuid')`, generated by the database | all three |
| `createdAt` | `@CreateDateColumn({ type: 'timestamptz' })` | all three |
| `updatedAt` | `@UpdateDateColumn({ type: 'timestamptz' })` | updatable, deletable |
| `deletedAt` | `@DeleteDateColumn({ type: 'timestamptz', nullable: true })`, so TypeORM's `find*` skip soft-deleted rows | deletable |

A new instance has these unset until the database fills them. There are also archivable, admin and manager variants, such as `TypeOrmArchivableEntity` and `TypeOrmUpdatableAdminEntity`. Column names are the property names. Use a naming strategy in `overrides` for snake case.

`timestamptz` is a PostgreSQL and CockroachDB type. For MySQL or SQLite use `PortableBaseEntity`, `PortableUpdatableEntity` or `PortableDeletableEntity`, which leave the column types to the driver.

## Usage

### Create, read, update and delete

Repositories depend on `TypeOrmAdapterPort`. It works inside the open transaction when there is one.

`src/repositories/user/user.repository.ts`

```ts
import { Injectable } from '@nestjs/common';
import { FilterOperationType, SortOrderType, type SearchResult } from '@archinest/core';
import { TypeOrmAdapterPort } from '@archinest/postgres-typeorm';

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

### Transactions

Put `@Transactional()` on the logic method.

`src/logics/user/user.logic.ts`

```ts
import { Injectable } from '@nestjs/common';
import { Transactional, NotFoundError } from '@archinest/core';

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

Nested `@Transactional()` calls join the open transaction, and only the outermost one commits. All seven propagation modes of `@Transactional()` map onto `@nestjs-cls/transactional`: `requires-new` opens an independent transaction, `nested` uses a savepoint, `mandatory` and `never` throw when violated. Outside an HTTP request the runner opens its own CLS context. Database errors that leave the method, including constraint violations raised at commit, are mapped. Other errors pass through unchanged.

### Adapter

`TypeOrmAdapter` is the class behind the port. Inject it when you need TypeORM objects or query builders.

| Member | Behaviour |
| --- | --- |
| `manager`, `repository(Entity)`, `createQueryBuilder(Entity, alias)` | TypeORM objects bound to the open transaction, if any |
| `dataSource`, `isInTransaction` | The data source, and whether a transaction is open |
| `create(entity)`, `bulkCreate(entities)` | Plain `INSERT`. A duplicate raises `DatabaseConstraintError` and never becomes an update. Generated columns are written back onto the instance |
| `getByUuid(Entity, uuid, { withDeleted })` | `null` when missing or soft-deleted |
| `update(Entity, uuid, changes)` | Load, merge, save, so `updatedAt` and subscribers behave. `null` when missing. `uuid`, `createdAt`, `updatedAt` or `deletedAt` in `changes` raises `InvalidArgumentError` |
| `delete`, `bulkDelete` | Hard delete. Returns whether a row went, or how many |
| `softDelete`, `restore` | Sets and clears `deletedAt` |
| `search(Entity, query, options)` | Filters, sort and pagination from a core `SearchQuery` |
| `executeSearchQuery(qb, query, options)` | The same on a query builder you built |
| `execute(sql, params)`, `scalars(sql, params)` | Raw SQL with bound parameters. `scalars` returns the first column |
| `explain(sql, params)` | The query plan |
| `guard(fn)` | Runs any TypeORM code and maps its errors |
| `check(key, timeoutMs)` | Health, see [Health check](#health-check) |

Direct use of `manager` and `repository()` is not wrapped. Use `guard`, or `@Transactional()`, to map their errors.

`src/repositories/user/user-report.repository.ts`

```ts
import { Injectable } from '@nestjs/common';
import type { SearchQuery, SearchResult } from '@archinest/core';
import { TypeOrmAdapter } from '@archinest/postgres-typeorm';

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

Filters passed to `executeSearchQuery` refer to fields of the main entity.

### Search

`search` takes a core `SearchQuery`, which `SearchInputDto` implements, so a controller can pass the request body on. The options are `{ withDeleted?: boolean; countThreshold?: number }`.

| `FilterOperationType` | Condition |
| --- | --- |
| `Equal`, `NotEqual` | `=`, `<>`. A `null` value becomes `IS NULL` or `IS NOT NULL` |
| `LessThan`, `LessThanOrEqual`, `GreaterThan`, `GreaterThanOrEqual` | `<`, `<=`, `>`, `>=` |
| `InList`, `NotInList` | `IN`, `NOT IN`. The value must be an array |
| `IsNull`, `IsNotNull` | `IS NULL`, `IS NOT NULL` |
| `Like` | Contains, case sensitive on PostgreSQL |
| `ILike`, `Contains` | Contains, case insensitive (`ILIKE` on PostgreSQL, `LOWER(..) LIKE` elsewhere) |
| `StartsWith`, `EndsWith` | Prefix or suffix, case sensitive on PostgreSQL |

Values are bound parameters. Field names are checked against the entity metadata, and an unknown field raises `InvalidArgumentError`. `%`, `_` and `\` in text operations match literally.

Pages start at 1 and `page * pageSize` may not pass `maxItems` (`PAGINATION.MAX_ITEMS`, `10000` by default), otherwise `OutOfRangeError` is raised. A paged search without a sort orders by primary key.

The result is `{ items, totalCount, totalCountEstimated }`. No count query runs when the search has no pagination, or when page 1 is not full. Otherwise, on PostgreSQL, the count is bounded by `COUNT_THRESHOLD`. Up to the threshold the total is exact. Above it the planner estimate from `EXPLAIN` is returned with `totalCountEstimated: true`, so an API can show `10000+`. Other drivers always count exactly. A `countThreshold` passed per call overrides the configured one.

### Health check

`check(key = 'database', timeoutMs = 3000)` runs `SELECT 1` on a connection of its own, so an aborted transaction cannot affect it, and never throws.

```ts
import type { HealthResult, TypeOrmAdapterPort } from '@archinest/postgres-typeorm';

export function databaseHealth(database: TypeOrmAdapterPort): Promise<HealthResult> {
  return database.check('database', 2000);
}
```

It resolves to `{ database: { status: 'up', latencyMs } }`, or to `status: 'down'` with `code` (`DATABASE_TIMEOUT` or `DATABASE_UNAVAILABLE`) and `message`. Driver messages are never included. The shape is compatible with `@nestjs/terminus`.

### Named databases

Give a second connection a `name`. Inject its adapter with `getTypeOrmAdapterToken(name)` and pass the name to `@Transactional()`.

```ts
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

## Errors

`mapTypeOrmError(error)` returns a core `BaseError` with the original as `cause`. Constraint, table, column and field names go into `details`, row values never do. `isDatabaseError(error)` tells whether an error is one the mapper handles.

| Cause | Error |
| --- | --- |
| Unique violation (`23505`, `ER_DUP_ENTRY`, `SQLITE_CONSTRAINT_UNIQUE`, SQL Server 2627 and 2601) or foreign key violation | `DatabaseConstraintError` |
| Not null, check or exclusion violation | `DatabaseIntegrityError` |
| Invalid or oversized data (`22xxx`) | `InvalidArgumentError` |
| Serialization failure | `DatabaseSerializationError` |
| Deadlock | `DatabaseDeadlockError` |
| Lock not available, or statement cancelled by timeout | `DatabaseTimeoutError` |
| Connection refused, pool timeout, server shutting down, too many connections (PostgreSQL) | `DatabaseConnectionError` |
| MySQL out of memory or too many connections | `DatabaseResourceExhaustedError` |
| `EntityNotFoundError` (`findOneOrFail`) | `NotFoundError` |
| Anything else from TypeORM | `DatabaseQueryError` |

`DatabaseSerializationError` and `DatabaseDeadlockError` are marked `retryable`. Retry the whole logic method.

## Migrations and the CLI

`createCliDataSource` builds a `DataSource` for the TypeORM CLI. It takes the `config` form of the module options, or `DataSourceOptions`, and turns `synchronize` and `migrationsRun` off, so the CLI changes the schema only when a command asks for it. A `DataSource` instance is returned unchanged.

`src/configs/data-source.ts`

```ts
import { createCliDataSource } from '@archinest/postgres-typeorm';

const dataSource = createCliDataSource({
  config: config.POSTGRES,
  entities: ['dist/**/*.entity.js'],
  migrations: ['dist/migrations/*.js'],
});

export default dataSource;
```

```bash
npx tsc
npx typeorm migration:generate -d dist/configs/data-source.js src/migrations/Init
npx tsc
npx typeorm migration:run -d dist/configs/data-source.js
```

The same steps are available in code. `runMigrations(dataSource, mode)` returns the names it applied, `hasPendingMigrations(dataSource)` reports whether any are left, and `revertLastMigration(dataSource, mode)` undoes one. `mode` is `all` (default), `each` or `none`. They open and close the connection when it is not open.

```ts
import { hasPendingMigrations, runMigrations } from '@archinest/postgres-typeorm';

if (await hasPendingMigrations(dataSource)) {
  console.log(await runMigrations(dataSource, 'each'));
}
```

## Testing

`InMemoryTypeOrmModule` provides `TypeOrmAdapterPort` and an `TransactionRunner` without a database. It keeps soft delete, search and rollback. Install `@nestjs/testing` as a development dependency.

```ts
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { InMemoryTypeOrmAdapter, InMemoryTypeOrmModule } from '@archinest/postgres-typeorm';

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

This prints `1`, `DatabaseConstraintError` and `1`.

- Register unique fields with `registerUnique` to test conflicts.
- Column defaults are applied by the database, so set values such as `rank` in code when tests depend on them.
- `setHealthy(false)` makes `check()` report `down`.

### Known limits of the in-memory adapter

- It runs no SQL: `execute`, `scalars` and `explain` need an answer registered with `stubExecute`.
- Its search does not reject unknown field names.
- Its `requires-new` does not survive a rollback of the outer unit.

Test repositories with joins or raw SQL against a real PostgreSQL server.

## License

[MIT](https://github.com/SyntaxArc/ArchiNest/blob/master/LICENSE)
