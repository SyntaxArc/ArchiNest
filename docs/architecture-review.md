# Library architecture review against ArchiPy

This review compares the ArchiNest library with ArchiPy's source tree (`SyntaxArc/ArchiPy`, read on 2026-11-25), not only its documentation. It covers placement and layout: which package owns which concept, and how files are organised inside a package. It is not a line-by-line code review.

The target layout that comes out of it is in [ARCHITECTURE.md § Library architecture](../ARCHITECTURE.md#library-architecture).

## What ArchiPy actually looks like

ArchiPy is a monorepo of one core distribution and one distribution per infrastructure:

```
archipy/                         core distribution
├── configs/
│   ├── base_config.py
│   ├── config_template.py
│   └── sections/                every section: auth, keycloak, redis, otel, sqlalchemy, kafka, …
├── models/
│   ├── dtos/                    base DTOs, pagination, sort, search
│   ├── entities/
│   ├── errors/                  grouped by concern
│   │   ├── auth_errors.py
│   │   ├── business_errors.py
│   │   ├── database_errors.py
│   │   ├── keycloak_errors.py
│   │   ├── network_errors.py
│   │   ├── resource_errors.py
│   │   ├── system_errors.py
│   │   └── validation_errors.py
│   └── types/
├── helpers/
│   ├── decorators/              tracing, ttl_caching, metrics, retry_policy, timeout_limit, …
│   ├── interceptors/
│   └── utils/                   jwt_utils, password_utils, totp_utils, otel, datetime, …
└── adapters/base/sqlalchemy/    shared SQL base: atomic, query_helpers, driver_errors, ports

packages/
├── postgres/                    3 files on top of adapters/base/sqlalchemy
├── redis/                       ports.py, adapters.py, mocks.py, error_mapping.py,
│                                port_mixins/ and adapter_mixins/ — one file per data type
├── keycloak/                    ports.py, adapters.py, auth.py, _base.py, _connection.py,
│                                _protocols/{oidc,uma,authzen}/{adapter,port}.py
│                                _resources/{users,roles,groups,clients,…}/{adapter,port}.py
└── kafka/ minio/ temporal/ vault/ …
```

Two rules fall out of this tree:

1. **Core owns every concept that needs no driver.** Config sections, the full error taxonomy, pagination DTOs, and helpers such as JWT, password and TOTP utilities live in core even when only one extra uses them. An extra package holds only code that needs its driver.
2. **Every extra has the same shape.** A port, an adapter, a mock and an error mapping at the top, and sub-areas split into one folder per resource with a port and an adapter each.

## Findings

| # | Finding | ArchiPy | ArchiNest today | Severity |
| --- | --- | --- | --- | --- |
| 1 | The package split is right | `archipy` core plus `packages/*` | `@archinest/core` plus one package per infrastructure | — matches |
| 2 | The application layer tree is right | `configs/ models/ repositories/ logics/ services/` | the same, `services/` renamed to `controllers/`, enforced by lint | — matches |
| 3 | Packages disagree on internal layout, and some folders are overloaded | the same shape in every package | `postgres-typeorm/src` has 26 files in one folder, `keycloak/src` has 19; `redis` and `observability` use subfolders | High |
| 4 | Files are too large | Keycloak split into 3 protocols and 20 resources; Redis split per data type | `keycloak.adapter.ts` 798 lines, `keycloak.mock.ts` 848, `redis.adapter.ts` 755, `redis.mock.ts` 930 | High |
| 5 | Config sections live in the wrong place | all sections in core `configs/sections/` | each package defines its own section | Medium |
| 6 | Errors live in the wrong place | all errors in core `models/errors/`, grouped by concern; extras only map | one flat `errors.ts` in core; Keycloak, Redis and TypeORM define their own error classes | Medium |
| 7 | Core has no `helpers/` | JWT, password, TOTP utils and the tracing, TTL-cache, metrics, retry and timeout decorators live in core | auth utils sit in `@archinest/keycloak`, `@TtlCache` in `@archinest/redis`; code that needs no Keycloak or Redis connection requires installing them | Medium |
| 8 | No shared SQL base | `adapters/base/sqlalchemy/` shared by every SQL package | `postgres-typeorm` has search, pagination and error mapping; `postgres-prisma` has none, so the two drivers are not interchangeable | Medium |
| 9 | The starter's `configs/` is overloaded | `configs/` holds config and `containers.py` | 11 files flat: modules, sections and health indicators mixed | Low |

## Decisions

These are recorded once here so each package refactor follows them without re-deciding.

- **Core owns driver-free concepts.** Config sections, errors, pagination and sort DTOs, and pure helpers move to core. Core may depend on small dependency-free libraries (`jose`), never on a driver or SDK.
- **No re-exports.** A symbol has one import path. When a symbol moves to core, the extra stops exporting it.
- **Resources are composed, not mixed in.** ArchiPy builds one flat adapter from Python mixins. TypeScript mixins with abstract-class ports type poorly, so an ArchiNest adapter exposes each resource as a property: `keycloak.users.create(…)`, `keycloak.roles.assignRealm(…)`. Each resource port is also its own DI token, so a repository adapter can depend on only the resource it uses.
- **No underscore folders.** ArchiPy's `_base`, `_connection` and `_resources` use Python's private convention. ArchiNest uses `internal/` for what is not exported, and plain `protocols/` and `resources/`.

## Roadmap

Each step is one branch and one merge request, verified before the next starts.

| Step | Scope | Status |
| --- | --- | --- |
| 1 | `@archinest/keycloak` to the layout standard; Keycloak and auth sections, Keycloak and auth errors, and JWT, password and TOTP utils move to core | merged |
| 2 | Core error taxonomy split by concern; remaining Redis and TypeORM errors move to core | merged |
| 3 | `@archinest/redis` to the layout standard, split per data type; `@TtlCache` moves to core `helpers/decorators/` | merged |
| 4 | Shared SQL base in core: pagination, sort, filter DTOs and the search contract; `postgres-prisma` and `postgres-typeorm` both implement it | merged |
| 5 | `@archinest/postgres-typeorm` and `@archinest/postgres-prisma` to the layout standard; `TypeOrmConfigSection` moves to core | merged |
| 6 | `@archinest/observability` to the layout standard; config section moves to core | merged |
| 7 | Starter: finish the integration upgrade on the new layout and tidy `configs/` | planned |

### Step 2 notes

Status and code changes for callers:

- `BusinessRuleViolationError` answers 409 instead of 422. Breaking.
- `InternalError` has code `INTERNAL_ERROR` instead of `INTERNAL`.
- `RateLimitedError` (`RATE_LIMITED`) is now `RateLimitExceededError` (`RATE_LIMIT_EXCEEDED`), with `retryAfterSeconds` read from `details`. `KeycloakRateLimitedError` extends it.
- `LockNotAcquiredError` (`LOCK_NOT_ACQUIRED`) is now core `ResourceLockedError` (`RESOURCE_LOCKED`), still 409.
- Redis no longer exports the cache errors or `RateLimitExceededError`; import them from `@archinest/core`.
- Default messages follow ArchiPy's English text, for example `Requested resource not found`.
- `InvalidPasswordError` moves to `validation.errors.ts`; its code and 400 status are unchanged.

TypeORM mapping now follows ArchiPy's driver error classification:

| Kind | Before | After |
| --- | --- | --- |
| Unique, foreign key | `AlreadyExistsError`, `ConflictError` | `DatabaseConstraintError` (409) |
| Not null, check, exclusion | `InvalidArgumentError`, `ConflictError` | `DatabaseIntegrityError` (409) |
| Serialization, deadlock | `ConflictError` with codes `SERIALIZATION_FAILURE`, `DEADLOCK_DETECTED` | `DatabaseSerializationError`, `DatabaseDeadlockError` (409) |
| Lock not available, statement timeout | `ConflictError`, `InternalError` | `DatabaseTimeoutError` (408) |
| Server unavailable | `InternalError`, `DATABASE_UNAVAILABLE` | `DatabaseConnectionError` (503) |
| Anything else | `InternalError`, `DATABASE_ERROR` | `DatabaseQueryError` (500) |

Invalid data (`22xxx`) stays `InvalidArgumentError` and `EntityNotFoundError` stays `NotFoundError`. The health check payload keeps `DATABASE_UNAVAILABLE` and `DATABASE_TIMEOUT`.

### Step 4 notes

Core now holds the SQL base: `adapters/base/sql/` (search types, validation, in-memory search, SQLSTATE classification), `models/types/` (`SortOrderType`, `FilterOperationType`) and the `PaginationDto`, `SortDto`, `FilterDto` and `SearchInputDto` classes. `@archinest/postgres-prisma` gained `searchPrisma` and `mapPrismaError`, so it takes the same `SearchQuery` as `@archinest/postgres-typeorm`.

Breaking changes for callers of `@archinest/postgres-typeorm`:

- `Sort.field` is now `Sort.column`.
- `'asc' | 'desc'` is now `SortOrderType.Ascending | SortOrderType.Descending`.
- `sort` is an array only. A single `Sort` object is no longer accepted.
- `SearchResult.total` and `totalEstimated` are now `totalCount` and `totalCountEstimated`.
- `FilterOperation` is now `FilterOperationType`, imported from `@archinest/core`. The package no longer exports `FilterOperation`, `Filter`, `Sort`, `SortOrder`, `Pagination`, `SearchResult`, `DEFAULT_MAX_ITEMS` or `escapeLike`.
- `search(entity, options)` is now `search(entity, query?, options?)`. `query` is a core `SearchQuery`; `options` is `TypeOrmSearchOptions` (`withDeleted`, `countThreshold`). `executeSearch` and `executeSearchQuery` change the same way. `SearchOptions` is gone.
- A page past the item limit raises `OutOfRangeError` (a subclass of `InvalidArgumentError`, same 400) instead of a plain `InvalidArgumentError`.

Other changes:

- `BaseDto.validate` now lists the violations of nested objects; before, they were dropped.
- `classifySqlState` in core holds the PostgreSQL SQLSTATE table. The TypeORM mapper keeps its MySQL, SQLite and SQL Server tables and its detection logic.
- Prisma `contains`, `startsWith` and `endsWith` do not escape `%` and `_`. `searchPrisma` escapes them with `escapeLike`, so a text filter means the same on both drivers.

### Step 5 notes

Both SQL packages follow the layout standard; `index.ts` of each is unchanged apart from the moved section. Breaking changes for callers of `@archinest/postgres-typeorm`:

- `TypeOrmConfigSection`, `SSL_MODES`, `SslMode` and `TypeOrmConnectionConfig` are imported from `@archinest/core`. The package no longer exports them. The section is not added to `BaseConfig`: an application picks Prisma or TypeORM and declares `override POSTGRES = new TypeOrmConfigSection()`, as before.
- `TypeOrmAdapter.update` rejects `uuid`, `createdAt`, `updatedAt` and `deletedAt` in `changes` with `InvalidArgumentError` (`<field> cannot be changed`) before querying, as `InMemoryTypeOrmAdapter` already did. The in-memory adapter now checks before looking the row up, so an unknown uuid with a forbidden field throws instead of returning `null`.

The error mappers stay in `adapters/` and exported: applications call the driver through `postgres.client`, `manager` and `repository()` outside the adapter. `buildPostgresUrl` is public API and lives in `adapters/`.

### Step 7 handoff

Steps 1 to 6 are merged on `main`. Step 7 targets `archinest-starter` and is the only step left.

State of the starter at handoff:

- **Uncommitted work.** `archinest-starter` has unfinished work from an earlier session: a modified `package.json` and untracked `docker-compose.yml` and `docker/`. Review it before building on it; it predates steps 2 to 6.
- **Old APIs.** The starter still uses the APIs from before the refactor. It must move to the new ones:
  - Redis: `redis.<cmd>` becomes `redis.<group>.<cmd>`. See `packages/redis/README.md` § Migration.
  - Keycloak: the composed API. See `packages/keycloak/README.md`.
  - Search: `Sort.column`, `SortOrderType`, an array-only `sort`, and `totalCount`/`totalCountEstimated`. See the step 4 notes.
  - Errors: the split error taxonomy. See the step 2 notes.
  - Config: `RedisConfigSection`, `TypeOrmConfigSection` and `OtelConfigSection` are imported from `@archinest/core`.
  - Config: remove `REDIS = …` and any observability section from the app config, because `BaseConfig` now has `REDIS` and `OTEL`.
- **`configs/` layout.** The starter's `configs/` needs tidying (finding 9): it holds 11 files flat, mixing modules, sections and health indicators.

Open decisions left with the maintainer:

- **409 vs 422.** `BusinessRuleViolationError` returns 409, as in ArchiPy. 422 is a one-line change.
- **Prisma constraint name.** `mapPrismaError` does not copy the constraint name into `details`, while the TypeORM mapper does.
- **Prisma fallback sort.** When a paged query has no sort, `searchPrisma` orders by `uuid`. There is no option to choose another column.

Review practice that caught real defects during steps 2 to 6:

- **Commits.** Rebuild every commit in a fresh worktree after `npm ci`. Agent-made branches twice contained a commit that did not build.
- **Integration suites.** Run them on throwaway containers, never on the starter's containers:
  - Postgres 17: `ARCHINEST_TEST_DATABASE_URL`, then `npm run test:integration` and `npm run test:integration:typeorm`.
  - Redis 7.4: `ARCHINEST_TEST_REDIS_URL`, then `npx vitest run packages/redis/test`.
