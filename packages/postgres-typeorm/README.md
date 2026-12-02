# @archinest/postgres-typeorm

The TypeORM alternative to `@archinest/postgres-prisma`. An application picks Prisma or TypeORM beneath the same architecture: logics keep using `@Atomic()` from `@archinest/core`, errors stay the core taxonomy, configuration stays `SECTION__FIELD`.

The rule behind it is the same as everywhere in ArchiNest: if Nest or the library already does it, configure it. Transactions are `@nestjs-cls/transactional` with its TypeORM adapter. Queries are TypeORM. This package only wires them, maps errors and adds the ArchiPy-style helpers.

## Install

```
npm install @archinest/postgres-typeorm typeorm pg
```

Peers: `@nestjs/common`, `@nestjs/core` 12, `reflect-metadata`, `rxjs`, `typeorm` 1.1. Install the TypeORM driver you use (`pg` for Postgres).

## Wiring

```ts
import { BaseConfig, TypeOrmConfigSection } from '@archinest/core';
import { TypeOrmModule } from '@archinest/postgres-typeorm';

export class AppConfig extends BaseConfig {
  override POSTGRES = new TypeOrmConfigSection();
}

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({
        config: config.POSTGRES,
        entities: [User, Post],
      }),
    }),
  ],
})
export class AppModule {}
```

`TypeOrmConfigSection` lives in `@archinest/core` with the other sections. It is not a field of `BaseConfig`; an application that uses TypeORM overrides `POSTGRES` as above. It extends core's `PostgresConfigSection`, so `POSTGRES = new TypeOrmConfigSection()` replaces the field in `BaseConfig` without breaking anything that reads `HOST`, `PORT`, `USERNAME`, `PASSWORD`, `DATABASE` or `POOL_SIZE`. Any object with those six fields works as `config`.

Extra fields, all settable as `POSTGRES__NAME`:

| Field | Default | Meaning |
| --- | --- | --- |
| `SCHEMA` | `public` | Postgres schema |
| `SSL_MODE` | `disable` | `disable`, `require`, `verify-ca`, `verify-full` |
| `SSL_ROOT_CERT`, `SSL_CERT`, `SSL_KEY` | empty | PEM file paths, read at startup. Cert and key go together |
| `APPLICATION_NAME` | empty | Shown in `pg_stat_activity` |
| `CONNECT_TIMEOUT_MS`, `IDLE_TIMEOUT_MS` | `0` (driver default) | Pool timeouts |
| `STATEMENT_TIMEOUT_MS`, `LOCK_TIMEOUT_MS` | `0` (off) | Session `statement_timeout` and `lock_timeout` |
| `SLOW_QUERY_MS` | `0` (off) | TypeORM `maxQueryExecutionTime` |
| `LOGGING` | `false` | TypeORM query logging |
| `SYNCHRONIZE` | `false` | Schema sync. Keep off outside tests |
| `MIGRATIONS_RUN` | `false` | Run pending migrations at startup |
| `MIGRATIONS_TABLE` | `migrations` | Migrations table |
| `COUNT_THRESHOLD` | `10000` | See search totals below |

Another driver, or full control over the options, goes through `dataSource`, which takes any TypeORM `DataSourceOptions` or a `DataSource` instance:

```ts
TypeOrmModule.forRoot({ dataSource: { type: 'mysql', url, entities: [User] } });
```

`overrides` on the config form merges raw Postgres options over what the section produced. `isolationLevel` sets the default transaction isolation. `countThreshold` and `maxItems` apply to search.

The module is global. It registers `ClsModule` with the transactional plugin, so an application with its own `ClsModule.forRoot` must reuse that plugin instead of registering two. It exports `TypeOrmAdapter`, `TypeOrmAdapterPort`, `AtomicRunner`, `TypeOrmService` and the `DataSource` class token. The data source is initialized before any dependent provider is created and destroyed on application shutdown.

## Unit of work

Nothing changes in the logic layer.

```ts
@Injectable()
export class UserLogic {
  constructor(private readonly users: UserRepository) {}

  @Atomic()
  async register(email: string): Promise<User> { ... }
}
```

`TypeOrmAtomicRunner` implements core's `AtomicRunner` on `TransactionHost`. Nested `@Atomic()` calls join the open transaction (`required`). All seven propagation modes map onto `@nestjs-cls/transactional`: `requires-new` opens an independent transaction, `nested` uses a savepoint, `mandatory` and `never` throw when violated. Outside an HTTP request the runner opens its own CLS context.

Errors that escape the unit of work and come from the database, including constraint violations raised at commit, are mapped to the core taxonomy before they leave. Domain errors and unrelated errors pass through untouched.

## Adapter

`TypeOrmAdapter` is the analogue of ArchiPy's SQLAlchemy adapter. Repositories inject it and use the ambient entity manager, which is the open transaction when there is one.

| Member | Behaviour |
| --- | --- |
| `manager`, `repository(Entity)`, `createQueryBuilder(Entity, alias)` | Ambient TypeORM objects |
| `dataSource`, `isInTransaction` | |
| `create(entity)`, `bulkCreate(entities)` | Plain `INSERT`. A duplicate raises `DatabaseConstraintError`, in the in-memory adapter too, and it never turns into an update. Generated columns are written back onto the instance |
| `getByUuid(Entity, uuid, { withDeleted })` | `null` when missing or soft-deleted |
| `update(Entity, uuid, changes)` | Load, merge, save, so `updatedAt` and subscribers behave. `null` when missing. `changes` holding `uuid`, `createdAt`, `updatedAt` or `deletedAt` raises `InvalidArgumentError` (`<field> cannot be changed`) before any query, in the in-memory adapter too |
| `delete`, `bulkDelete` | Hard delete. Returns whether a row went / how many |
| `softDelete`, `restore` | Sets and clears `deletedAt` |
| `search(Entity, query, options)` | Declarative filters, sort and pagination from a core `SearchQuery` |
| `executeSearchQuery(qb, query, options)` | The same on a query builder you built, with joins |
| `execute(sql, params)` | Raw SQL on the ambient manager |
| `guard(fn)` | Run any TypeORM code and get mapped errors |
| `check(key?, timeoutMs?)` | Health, see below |

Every helper maps driver errors. Raw `manager` and `repository` use is not wrapped; inside `@Atomic()` the runner maps what escapes.

### Search

The search contract lives in `@archinest/core` and is the same one `@archinest/postgres-prisma` implements, so a repository can switch drivers without changing its queries. `search(Entity, query, options)` takes a core `SearchQuery` and this package's `TypeOrmSearchOptions`:

```ts
import { FilterOperationType, SortOrderType } from '@archinest/core';

const page = await this.db.search(
  User,
  {
    filters: [
      { field: 'email', operation: FilterOperationType.Contains, value: 'example' },
      { field: 'rank', operation: FilterOperationType.InList, value: [1, 2, 3] },
    ],
    sort: [{ column: 'createdAt', order: SortOrderType.Descending }],
    pagination: { page: 2, pageSize: 20 },
  },
  { withDeleted: false },
);
```

`TypeOrmSearchOptions` is `{ withDeleted?: boolean; countThreshold?: number }`. An HTTP request can be bound with core's `SearchInputDto`, which implements `SearchQuery`.

Operations (`FilterOperationType`): `Equal`, `NotEqual`, `LessThan`, `LessThanOrEqual`, `GreaterThan`, `GreaterThanOrEqual`, `InList`, `NotInList`, `Like`, `ILike`, `StartsWith`, `EndsWith`, `Contains`, `IsNull`, `IsNotNull`. Values are always bound parameters. Field names are checked against the entity metadata, so an unknown or hostile field is an `InvalidArgumentError`, never SQL. Text operations treat `%`, `_` and `\` literally. `ILike` and `Contains` use `ILIKE` on Postgres and `LOWER(..) LIKE` elsewhere.

Pagination is 1-based and `page * pageSize` may not pass `maxItems` (10000), as in ArchiPy; going past it raises `OutOfRangeError`. A paged query without a sort orders by primary key so pages are stable.

The result is `{ items, totalCount, totalCountEstimated }`. Totals follow ArchiPy: no count when the page answers it; otherwise on Postgres the count is bounded by `COUNT_THRESHOLD`. Up to the threshold the total is exact. Above it the planner estimate from `EXPLAIN` is returned with `totalCountEstimated: true`, so an API can show `10000+`. Other drivers always count exactly. `countThreshold` per call overrides the configured one.

### Health

`check(key = 'database', timeoutMs = 3000)` runs `SELECT 1` on a connection of its own, so an aborted transaction cannot poison it, and never throws:

```ts
{ database: { status: 'up', latencyMs: 2 } }
{ database: { status: 'down', latencyMs: 3001, code: 'DATABASE_TIMEOUT', message: 'Database did not answer in time' } }
```

The shape is `@nestjs/terminus` compatible: return it from a custom indicator. Driver messages are never included.

## Entities

```ts
@Entity('accounts')
export class Account extends TypeOrmDeletableEntity {
  @Column({ unique: true })
  email!: string;
}
```

`TypeOrmBaseEntity`, `TypeOrmUpdatableEntity` and `TypeOrmDeletableEntity` extend core's `BaseEntity`, `UpdatableEntity` and `DeletableEntity`, so `instanceof` and `isDeleted` work. They add the decorated columns:

| Column | Decorator |
| --- | --- |
| `uuid` | `@PrimaryGeneratedColumn('uuid')`, generated by the database with `gen_random_uuid()` |
| `createdAt` | `@CreateDateColumn({ type: 'timestamptz' })` |
| `updatedAt` | `@UpdateDateColumn({ type: 'timestamptz' })` |
| `deletedAt` | `@DeleteDateColumn({ type: 'timestamptz', nullable: true })`, which makes TypeORM's `find*` skip soft-deleted rows |

A new instance has all four unset until the database fills them. The columns are `timestamptz`, which is Postgres and CockroachDB only. For MySQL or SQLite declare your own base with the types that driver supports.

Column names are TypeORM's default (the property name). Add a naming strategy through `overrides` if you want snake case.

## Errors

`mapTypeOrmError(error)` returns a core `BaseError` with the original as `cause`. PostgreSQL SQLSTATE codes are classified by core's `classifySqlState`, the same function `@archinest/postgres-prisma` uses for driver adapter errors. Constraint metadata (`constraint`, `table`, `column`, `fields`) goes into `details`; values from the failing row never do.

| Cause | Error |
| --- | --- |
| Unique violation (`23505`, `ER_DUP_ENTRY`, `SQLITE_CONSTRAINT_UNIQUE`, SQL Server 2627/2601), foreign key violation | `DatabaseConstraintError` |
| Not null, check, exclusion violation | `DatabaseIntegrityError` |
| Invalid or oversized data (`22xxx`) | `InvalidArgumentError` |
| Serialization failure | `DatabaseSerializationError` |
| Deadlock | `DatabaseDeadlockError` |
| Lock not available, statement cancelled by timeout | `DatabaseTimeoutError` |
| Connection refused, pool timeout, server shutting down, too many connections | `DatabaseConnectionError` |
| `EntityNotFoundError` (`findOneOrFail`) | `NotFoundError` |
| Anything else from TypeORM | `DatabaseQueryError` |

`isDatabaseError(error)` tells whether an error is one the mapper owns. Both functions are exported because applications call the driver through `manager` and `repository()` outside the adapter and need to map what escapes.

## Migrations and the CLI

```ts
export default createCliDataSource({
  config: buildConfig(AppConfig).POSTGRES,
  entities: ['dist/**/*.entity.js'],
  migrations: ['dist/migrations/*.js'],
});
```

`createCliDataSource` accepts the same inputs as the module and forces `synchronize` and `migrationsRun` off, so the CLI never alters a schema as a side effect. Use the compiled file with TypeORM's own CLI, which loads ES modules natively:

```
typeorm migration:generate -d dist/configs/data-source.js src/migrations/Init
typeorm migration:run -d dist/configs/data-source.js
```

Programmatic equivalents, which open and close the connection themselves when it is not open: `runMigrations(dataSource, mode)`, `revertLastMigration(dataSource, mode)`, `hasPendingMigrations(dataSource)`. `mode` is `all`, `each` or `none`.

## Testing without a database

`TypeOrmAdapterPort` is the abstract contract: `create`, `bulkCreate`, `getByUuid`, `search`, `update`, `delete`, `bulkDelete`, `softDelete`, `restore`, `check`. `TypeOrmAdapter` implements it on TypeORM; `InMemoryTypeOrmAdapter` implements it on maps with the same soft-delete behaviour, using core's `searchInMemory` for filter, sort and pagination.

```ts
const moduleRef = await Test.createTestingModule({
  imports: [InMemoryTypeOrmModule.forRoot()],
  providers: [UserLogic, UserRepository],
}).compile();
```

`InMemoryTypeOrmModule` provides the port and an `AtomicRunner` that snapshots the store and restores it when the work throws, so `@Atomic()` rollback can be asserted in unit tests. Register unique fields with `adapter.registerUnique(User, ['email'])` and force the health state with `setHealthy(false)`. The in-memory runner approximates `requires-new` with a savepoint: an inner commit is not preserved if the outer unit later fails.

Repositories that need query builders or raw SQL depend on `TypeOrmAdapter` and are tested against a real database.

## Migration

Search moved to the shared contract in `@archinest/core`. Callers of `search`, `executeSearch` and `executeSearchQuery` change as follows:

| Before | After |
| --- | --- |
| `FilterOperation` from this package | `FilterOperationType` from `@archinest/core` |
| `Filter`, `Sort`, `Pagination`, `SearchResult`, `DEFAULT_MAX_ITEMS`, `escapeLike` from this package | the same names from `@archinest/core`; `SortOrder` is replaced by `SortOrderType` |
| `{ field: 'rank', order: 'desc' }` | `{ column: 'rank', order: SortOrderType.Descending }` |
| `sort: { field: 'rank' }` | `sort: [{ column: 'rank' }]`; `sort` is always an array |
| `result.total`, `result.totalEstimated` | `result.totalCount`, `result.totalCountEstimated` |
| `search(User, { filters, sort, pagination, withDeleted, countThreshold })` | `search(User, { filters, sort, pagination }, { withDeleted, countThreshold })` |
| `SearchOptions` | `SearchQuery` (core) for the query, `TypeOrmSearchOptions` for `withDeleted` and `countThreshold` |
| `InvalidArgumentError` for a page past `maxItems` | `OutOfRangeError`, still an `InvalidArgumentError` |
| `TypeOrmConfigSection`, `SSL_MODES`, `SslMode`, `TypeOrmConnectionConfig` from `@archinest/postgres-typeorm` | the same names from `@archinest/core`; this package no longer exports them |
| `update(Entity, uuid, { uuid: ... })` ignored the change | `InvalidArgumentError`; `uuid`, `createdAt`, `updatedAt` and `deletedAt` cannot be changed |

## Source layout

```
src/
├── index.ts, typeorm.module.ts
├── ports/         TypeOrmAdapterPort, entity and health types
├── adapters/      TypeOrmAdapter, TypeOrmAtomicRunner, TypeOrmService, error mapper
├── mocks/         InMemoryTypeOrmAdapter, InMemoryAtomicRunner, InMemoryTypeOrmModule
├── entities/      TypeOrmBaseEntity, TypeOrmUpdatableEntity, TypeOrmDeletableEntity
├── search/        applyFilter, applySort, executeSearch
└── data-source/   data source options, migration helpers
```

Only `index.ts` is public; the package `exports` map has the single `.` entry.

## Tests

Unit tests run with `npm test`. The integration suite needs Postgres:

```
docker run -d --rm -p 54329:5432 -e POSTGRES_PASSWORD=pw -e POSTGRES_DB=archinest_test postgres:17-alpine
ARCHINEST_TEST_DATABASE_URL=postgresql://postgres:pw@localhost:54329/archinest_test npm run test:integration -- packages/postgres-typeorm/test
```

It proves nested `@Atomic()` reuse (same `pg_current_xact_id()`), rollback of both writes, `requires-new`, savepoints, mandatory and never, error mapping against real SQLSTATEs, soft delete, search with joins, planner-estimate totals, health, migrations, and a native-ESM run. The ESM step (`npm run test:esm -w @archinest/postgres-typeorm`) compiles a small app with `tsc` to ES modules, runs `typeorm migration:run` against its data source with the TypeORM CLI, boots it with `NestFactory`, and reverts.
