# Implementation notes

## Version matrix

| Component | Proposal | Installed | Note |
| --- | --- | --- | --- |
| Node | 22 LTS | 22.23.4 | |
| NestJS | 12.1.0 | 12.7.6 | Newer 12.x than proposed |
| TypeScript | 6.0.2 | 6.0.3 | Latest on npm is 7.0.2; held at 6 as the proposal requires |
| Prisma and client | 7.10.x | 7.10.1 | The `prisma` CLI is at 8.0.1, but `@prisma/client` has no 8 yet; `overrides` pin patched `mysql2` and `effect` under the 7 CLI |
| `@prisma/adapter-pg` | | 7.10.1 | Driver adapter used by the spike and integration test |
| `@nestjs-cls/transactional` | | 4.0.4 | |
| `@nestjs-cls/transactional-adapter-prisma` | 2.0.0 | 2.0.4 | Peers: prisma and client `> 4 < 9` |
| `nestjs-cls` | | 7.1.0 | |
| oxlint | pinned exactly | 1.99.0 | |
| `eslint-plugin-boundaries` | 7.2.0 | 7.4.5 | Newer than proposed |
| `eslint-plugin-import-x` | | 4.20.4 | Loaded as a JS plugin under the alias `import-order` |
| `eslint-import-resolver-typescript` | | 4.4.6 | Needed to resolve `.js` imports to `.ts` and the `@/` alias |
| `oxlint-tsgolint` | | 7.1.2000 | Type-aware rules |
| Vitest | | 5.1.2 | With `unplugin-swc` for decorator metadata |

## Smoke-test spike

Run first, against a real Postgres 17 container, before any package code. A throwaway project with a generated Prisma client (`prisma-client` generator, ESM output, `importFileExtension = "js"`), the `@prisma/adapter-pg` driver adapter, `ClsModule` with `ClsPluginTransactional` and `TransactionalAdapterPrisma`, and a hand-written legacy `@Transactional()` decorator over an abstract runner token.

| Question | Result |
| --- | --- |
| TypeScript 6.0.3 compiles Nest 12.5, Prisma 7.10.1 generated client and the transactional packages with `nodenext`, `strict`, `verbatimModuleSyntax` | Yes, zero errors |
| Compiled output runs as native ESM on Node 22 | Yes |
| Legacy method decorator with `experimentalDecorators` and `emitDecoratorMetadata` works for a custom `@Transactional()` | Yes. Property injection of the runner token on the prototype resolves through Nest DI |
| Nested `@Transactional()` reuses the outer transaction | Yes. An inner write was rolled back when the outer method threw; count was 0 afterwards, 2 after a successful commit |
| Transactional context outside an HTTP request | Works when wrapped in `ClsService.run`; `PostgresTransactionRunner` does this itself when no context is active |
| `oxlint --type-aware` with TypeScript 6 | Works with `oxlint-tsgolint` 7.0.2007; floating promises are reported |

The spike was removed once the same assertions existed as `packages/postgres-prisma/test/postgres.integration.spec.ts`.

## Deviations from the proposal

1. **Nest 12.5.0, TypeScript 6.0.3, transactional adapter 2.0.2.** Newer patch or minor releases than the proposal named. Nothing needed an older version.
2. **`PrismaService` is a wrapper, not a subclass of `PrismaClient`.** In Prisma 7 the generated client lives in the application, so a library cannot extend it. `PrismaService<TClient>` holds the client the application constructs and owns the connect and disconnect lifecycle (`OnModuleInit`, `OnApplicationShutdown`). `PostgresModule.forRoot` and `forRootAsync` take that client.
3. **`PostgresAdapter` exposes the ambient client.** It is the analogue of ArchiPy's session registry lookup: `.client` returns the open transaction client, or the plain client outside a transaction.
4. **`PrismaClientRef` abstract class** is the class token handed to the transactional adapter, so no string or symbol token is exposed. It resolves to the same client as `PrismaService.client`.
5. **`PostgresModule` is global and registers `ClsModule`.** `TransactionRunner` has to be visible to every logic, and the transactional plugin is a child of `ClsModule`. An application with its own `ClsModule.forRoot` must reuse the transactional plugin instead of registering two.
6. **The configuration is global, as in ArchiPy.** `BaseConfig.setGlobal` and `BaseConfig.globalConfig` hold one instance, and `ConfigModule` sets it and provides it to Nest. `ConfigModule` uses `@nestjs/config`, so `ConfigService` reads the same values. Until 0.1 `buildConfig` returned the instance and each application passed its sections to the modules.
7. **Propagation option on `@Transactional()`.** The proposal only required the decorator and token. `TransactionOptions.propagation` is a thin string union mapped onto the seven `@nestjs-cls/transactional` modes. It adds no new behaviour.
8. **Errors take `details` first.** `new UserAlreadyExistsError({ email })`, matching the proposal's example. The code override and cause go in the second argument.
9. **Preset settings are not inherited by oxlint `extends`.** oxlint 1.93 inherits `rules`, `jsPlugins` and `overrides` through `extends` but drops `settings`. The preset therefore works two ways: pass it directly with `-c`, or run `archinest-lint-config` to write an extending config with the boundaries settings copied in. Verified by execution.
10. **Override globs in the preset are `**/src/...`.** oxlint resolves `overrides[].files` relative to the config file, so a bare `src/...` glob in a preset inside `node_modules` never matched. This was a silent failure found while building the fixtures.
11. **Adapter element is listed first with `exclusive`.** In `eslint-plugin-boundaries` 7.2 descriptor matches accumulate and the adapter path also matches the repository pattern. Listing the adapter first with `exclusive: true` stops evaluation. The proposal's ordering (non-domain elements first) is kept, and adapter is added to it.
12. **Element `mode` is not used.** It is deprecated in 7.x. `partialMatch: false` is used instead and patterns carry the capture groups as `(*)`. Entry files (`src/*.ts`) are a `boundaries/files` category rather than an element.
13. **R5 uses `no-restricted-imports` instead of a boundaries module policy.** The module selector (`origin: external`, `dependency: { kind: value }`) did not fire in 7.2.0 under oxlint, tried with several shapes. `no-restricted-imports` with `allowTypeImports` gives the intended value-only restriction. `configs/` is exempt because the application wires the client there, and `@archinest/postgres-prisma` is imported by `app.module` and container modules.
14. **R9 and R11 are import-based.** `@Transactional` is blocked by import name outside logics, `ModuleRef` by import name outside adapters. Both can be defeated by aliasing through a re-export; the fixtures document the covered cases.
15. **`typescript/consistent-type-imports` is not enabled.** With `emitDecoratorMetadata`, constructor parameter types must be value imports and that rule reports them. `verbatimModuleSyntax` plus `import-order/consistent-type-specifier-style` cover the intent.
16. **No rule enforces explicit return types or relative-within-layer imports.** Both are listed in section 11. oxlint 1.93 has no rule for the first that is usable without false positives on Nest classes, and the second has no reliable static definition of a layer boundary beyond what boundaries already checks. They remain conventions.
17. **Violations fixture lives in `packages/lint-config/fixtures/violations`** as in the library tree, alongside a `clean` fixture that must pass.
18. **Integration test is gated.** It needs Postgres and a generated client, so it runs only when `ARCHINEST_TEST_DATABASE_URL` is set. `npm run test:integration` prepares the client and schema first.

## @archinest/keycloak

Built against Keycloak 26.8.2 (`quay.io/keycloak/keycloak:26.8.2`, `start-dev` with a realm import). Runtime dependency: `jose` 6.3.1, declared by both core and this package. No Keycloak SDK. The package follows the library layout standard in `ARCHITECTURE.md`: `ports/`, `adapters/`, `mocks/`, `protocols/oidc/`, `resources/{users,sessions,roles,role-mappings,groups,required-actions,clients,realms,attack-detection}/`, `nest/` and `internal/`. The old flat `KeycloakPort` methods are now `keycloak.<resource>.<method>`; the full rename table is in the package README under Migration.

| Question | Result |
| --- | --- |
| Plain HTTP over a Keycloak SDK | Yes. `node:http` and `node:https` cover form and JSON bodies, TLS options and timeouts; an SDK would add no capability and a heavy dependency |
| Integration run against a real server | Yes. 29 tests against Keycloak 26.8.2 passed; the container was stopped afterwards |
| Admin API with a realm-issued service account token | Only with the `kc-admin-api` client scope on the admin client. Without it every call is 401 (`Token is missing the required admin API scope` in the server log). Found by running it |
| Introspection | Needs the introspecting client in the token audience |

### Deviations and decisions

1. **The auth utilities and config sections live in core.** `JwtUtils`, `PasswordUtils`, `TotpUtils`, `AuthConfigSection`, `KeycloakConfigSection` and the Keycloak and auth errors need no Keycloak connection, so they moved to `@archinest/core` (`helpers/utils/`, `configs/sections/`, `models/errors/`). Core gained `jose` as a dependency. `@archinest/keycloak` does not re-export them: one import path per symbol.
2. **`BaseConfig` composes `KEYCLOAK` and `AUTH`.** Both sections validate cleanly with their defaults, so applications that do not use Keycloak set nothing.
3. **Admin client settings are separate from the application client.** `ADMIN_REALM`, `ADMIN_CLIENT_ID`, `ADMIN_CLIENT_SECRET`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, with a fallback to the application client's service account. ArchiPy uses one client.
4. **TLS is expressed as `VERIFY_SSL` plus `CA_FILE`**, where ArchiPy overloads `VERIFY_SSL` with a path. Config coercion is by default type, so a boolean cannot also hold a path.
5. **`TIMEOUT_SECONDS`** replaces ArchiPy's `TIMEOUT`, naming the unit. There is no proxy or pool option: Nest applications set proxies through the runtime environment, and keep-alive agents are always on.
6. **The issuer is enforced by default**, derived from `SERVER_URL` and `REALM`. ArchiPy only warns when no expected issuer is configured. Set `VERIFY_ISSUER=false` or `EXPECTED_ISSUER` behind a proxy with another public hostname. `typ` must be `Bearer` always, which rejects ID and refresh tokens.
7. **Only asymmetric algorithms are accepted for Keycloak tokens**, so `alg=none` and HS256 key confusion are impossible.
8. **Two errors beyond the five named in the brief.** `KeycloakBadRequestError` extends core `InvalidArgumentError` for 400 and unknown audiences; `KeycloakResourceExistsError` extends `AlreadyExistsError` for 409 on create, while other 409s use `ConflictError`.
9. **429 and 503 map to `RateLimitExceededError` and `UnavailableError`.** `KeycloakRateLimitedError` answers 429 and `KeycloakUnavailableError` answers 503, with codes `KEYCLOAK_RATE_LIMITED` and `KEYCLOAK_UNAVAILABLE`.
10. **Not ported from ArchiPy**: client scopes and mappers, organizations, identity providers, authentication flows, UMA and authorization services, AuthZEN, components, realm import and export, initial access tokens, cache clearing, JWT bearer grant. The brief named users, roles, groups, sessions, required actions, email actions, clients and realm basics. The adapter also has no sync/async split, no gRPC guard, and no `AuthContextManager`: `request.user` and `@CurrentUser()` take its place.
11. **No result DTO layer.** Responses are typed interfaces with an index signature so unknown Keycloak fields are kept. ArchiPy wraps each in a pydantic DTO and returns create, update, delete and assign result DTOs; here writes return `void` or the new id.
12. **No response caching of users or roles.** Only the JWKS, the client uuid lookup and optional introspection results are cached. ArchiPy caches user details for five minutes.
13. **Guards are HTTP only** and fail closed on other context types.
14. **`KeycloakMock` stores passwords in plain text** and validates tokens with the production verifier. `introspectToken` reports inactive for revoked tokens and ended sessions, which the local verifier does not notice, matching real behaviour.
15. **Unit tests use a fake HTTP server, not mocked fetch.** The adapter runs its real transport in them. The admin spec is split per resource under `test/admin/`.
16. **Resources are composed, not mixed in.** `KeycloakAdapter` and `KeycloakMock` expose each resource as a property and each resource port is its own DI token. Cross-resource work stays explicit: `RoleMappingsAdapter` takes `RolesPort` to read role representations, `RequiredActionsAdapter` takes `UsersPort`, and the client uuid cache lives on the internal connection.
17. **Group role assignment is in `roleMappings`**, next to user role assignment, while group membership is in `groups`.

### Needed core changes

None outstanding. The 429 and 503 errors and the `KEYCLOAK` and `AUTH` fields on `BaseConfig` that this section used to request now exist in core.

### Needed lint changes

None. The root `lint` script and `scripts/check-no-comments.mjs` gained the `packages/keycloak` paths, and the root `package.json` gained the workspace and `test:integration:keycloak`.

## Not done, by scope

Everything under "Not in v0.1" in the proposal, plus the starter application, which lives in `examples/starter`.

## @archinest/postgres-prisma search and errors

Added with the shared SQL base (`adapters/base/sql/` in core). Verified against `postgres:17-alpine` with Prisma 7.10.1 and `@prisma/adapter-pg` 7.10.1 (15 integration tests).

| Question | Result |
| --- | --- |
| Where the SQLSTATE sits with the driver adapter | `meta.driverAdapterError.cause.originalCode` on every error with a Postgres origin (`23505`, `23503`, `23502`, `22P02`, `42601`, `57014`, `40001`). `cause.code` is also set, but only for raw `pg` errors (`kind: 'postgres'`); typed kinds such as `UniqueConstraintViolation` carry `originalCode` alone |
| Which Prisma code carries it | Model operations raise `P2002`, `P2003` and `P2025`; raw queries raise `P2010`, so the SQLSTATE is the only classifier for them. A serialization failure in a `Serializable` transaction arrived as `P2010` with `40001`, not `P2034` |
| Connection refused | `P1001` with `meta.driverAdapterError.cause.kind = 'DatabaseNotReachable'`, no SQLSTATE |
| Unknown field in `where` | `PrismaClientValidationError` |
| `contains` with `%` | Not escaped by Prisma: it matched every row. `searchPrisma` escapes with `escapeLike` |

### Deviations and decisions

1. **The mapper detects errors by `name` and `code`,** not by `instanceof`, because the generated client lives in the application and the library cannot import it.
2. **No planner estimate.** `totalCountEstimated` is always `false`. A count runs only when the page does not answer the total.
3. **Paged queries without a sort order by `uuid`.** A delegate has no model metadata, so the primary column cannot be discovered as the TypeORM adapter does. A model without `uuid` has to pass a sort.
4. **Filter values are not operators.** Plain object values and the field names `AND`, `OR` and `NOT` are rejected, so a request cannot reach Prisma's nested relation or logical filters through a filter.
5. **The caller's `where` is ANDed with the filters,** which is where soft-delete conditions belong.

## @archinest/postgres-typeorm

TypeORM alternative to `@archinest/postgres-prisma`, built from the same pieces: `@nestjs-cls/transactional` with its TypeORM adapter beneath core's `TransactionRunner`.
## Observability (`@archinest/observability`)

Built from ArchiPy's observability and health-check tutorials. OpenTelemetry providers come from the `OTEL__*` config section (`OtelConfigSection` in `@archinest/core`, the `OTEL` field of `BaseConfig`), not from SDK environment auto-configuration. The SDK's own `OTEL_*` variables are honoured only with `OTEL__USE_STANDARD_ENV=true`, and only for settings still at their defaults.

### Versions

| Component | Installed | Note |
| --- | --- | --- |
| `typeorm` | 1.1.4 | Peer `>=1.1.0 <2`. 1.x ships an ES module build (`index.mjs`) next to CommonJS |
| `@nestjs-cls/transactional-adapter-typeorm` | 2.0.4 | Peers: typeorm `^0.3.2 \|\| ^1.0.0`. CommonJS only |
| `pg` | 8.23.1 | Dev dependency, the user installs the driver |

### Verified by execution

Integration suite against `postgres:17-alpine` (32 tests), plus `npm run test:esm -w @archinest/postgres-typeorm`.

| Question | Result |
| --- | --- |
| Nested `@Transactional()` reuses the outer transaction | Yes. Outer and inner read the same `pg_current_xact_id()`; `requires-new` reads a different one |
| Rollback of the outer method undoes the nested write | Yes. Count 0 after failure, 2 after success |
| Propagation modes against a real database | `requires-new` survives an outer rollback, `nested` rolls back only its savepoint, `mandatory` and `never` throw |
| ESM works | Yes. A small app compiled by `tsc` (nodenext, legacy decorators) boots under plain Node 22 ESM, and TypeORM's own CLI (`migration:run`, `migration:revert`) loads its compiled ES module data source with entity and migration globs |
| Vitest with `unplugin-swc` handles decorated TypeORM entities | Yes, no extra config |
| Mixing the ESM `typeorm` build with the CommonJS transactional adapter | Works. The adapter holds a second copy of `typeorm` but only calls methods on the data source it is given, so no class identity is shared. The error mapper therefore recognises `QueryFailedError` and `EntityNotFoundError` by name and by shape, not only by `instanceof` |

### Deviations and decisions

1. **Entity bases extend core's classes, with a placeholder `super` call.** Core's constructors are `protected` and require props, but TypeORM instantiates `new Entity()` with no arguments. The TypeORM bases pass an empty object to `super` and redeclare each field as `override x: T = undefined as never`, so a new instance has every managed field unset and the database fills them. The initializer is required by TypeScript (`TS2612`) and keeps behaviour identical with and without class-field define semantics. A core change that makes the props optional would remove the cast.
2. **`timestamptz` columns.** The bases are Postgres and CockroachDB only. Other drivers need their own base. TypeORM has no portable "timestamp with time zone" type and a plain `timestamp` on Postgres silently depends on server time zone.
3. **UUIDs come from the database** (`gen_random_uuid()`, with `uuidExtension: 'pgcrypto'` set by the options builder) rather than from the application as in ArchiPy. A preset primary key makes `save()` issue a `SELECT` first, and `create` here is a plain `INSERT` anyway, but generated keys keep `bulkCreate` to one statement.
4. **Column names are TypeORM defaults** (property names, camelCase). ArchiPy uses snake case. A naming strategy can be supplied through `overrides`; none ships, so a dependency is not added for one class.
5. **`create` is `INSERT`, not `save`.** `save` on an entity with a key would upsert and hide a duplicate. The adapter's contract is that a duplicate is `DatabaseConstraintError`. `update` is load, merge, save, to keep `updatedAt` and subscribers.
6. **Count threshold as a bounded count.** ArchiPy returns the planner estimate above `COUNT_THRESHOLD`. Here a `COUNT(*)` over the key query limited to `threshold + 1` decides whether the total is exact, and only then is `EXPLAIN (FORMAT JSON)` read for the estimate. Postgres family only; other drivers count exactly. ArchiPy's in-process count cache is not ported.
7. **Filters are declarative and the field is checked against entity metadata.** ArchiPy builds conditions from SQLAlchemy columns in the caller's code. In Nest the field usually arrives as a string from a request, so it is resolved through `metadata.findColumnWithPropertyPath` and rejected when unknown. The filter, sort and pagination types, their validation and the in-memory search live in core (`adapters/base/sql/`) and are shared with `@archinest/postgres-prisma`.
8. **`TypeOrmAdapterPort` is the narrow contract,** not the whole adapter. Query builders, raw SQL and the manager stay on `TypeOrmAdapter`, because an in-memory fake of a query builder would be a second ORM.
9. **The runner maps errors** that escape the unit of work, which is the only place a deferred constraint violation at `COMMIT` can be caught. Only errors recognised as database errors are converted. Network codes without a driver marker (`ECONNRESET`, `EPERM`) are left alone there but mapped inside `guard`.
10. **Health `check()` returns `{ [key]: { status, latencyMs, code?, message? } }` and never throws.** It is shaped for a `@nestjs/terminus` indicator but does not depend on terminus. It runs on its own query runner. Messages are fixed strings so a failed health endpoint cannot leak host names or credentials.
11. **`TypeOrmModule` is global and registers `ClsModule`,** for the same reason as `PostgresModule` (deviation 5 above). An application cannot import both modules; they both provide `TransactionRunner`.
12. **The data source is initialized in the provider factory,** not in `onModuleInit`, so providers that use the database in their own init hooks cannot run before the connection exists. The service still destroys it in `onApplicationShutdown`.
13. **Root workspace edits** were limited to adding `packages/postgres-typeorm` to `workspaces`, the lint and no-comments targets, and a `test:integration:typeorm` script.
## @archinest/redis

Mirrors ArchiPy's Redis adapter and its cache helpers. Verified against Redis 7.4 in standalone, a one node cluster, sentinel with a replica, and TLS with mutual authentication, plus the full port contract over both RESP2 and RESP3.

| Component | Installed | Note |
| --- | --- | --- |
| `ioredis` | 6.2.0 | Latest stable. 5.11.1 is the last 5.x. Defaults to RESP3 with the legacy reply mapping, so replies keep their RESP2 shapes |
| Redis server for tests | 7.4-alpine | Lua scripting and `SET ... KEEPTTL` and `GETDEL` needed, so 6.2 or newer |

Deviations from ArchiPy and from the brief:

1. **Own `RedisMock`.** ArchiPy's mock subclasses the adapter over `fakeredis`. `ioredis-mock` peers `ioredis ^5` and runs Lua through an interpreter, so the mock is a native in-memory `RedisPort` instead. It adds no dependency, has an injectable clock and `advanceTime`, and is held to the adapter by one shared contract suite (`test/support/contract/`, one file per resource) that runs against the mock in every build and against a real server in the integration run.
2. **`increx` is a Lua script.** ArchiPy calls the native `INCREX` command, which needs Redis 8.8. The adapter registers a script with the same arguments and result (`[value, applied]`), which runs on any Redis with scripting. `deleteIfEquals` and `pexpireIfEquals` are two further scripts, behind `redis.keys` methods so the mock can offer them too.
3. **No connection pool.** ioredis multiplexes commands over one connection per client. `MAX_CONNECTIONS` has no equivalent and is not offered. `HEALTH_CHECK_INTERVAL`, `SOCKET_KEEPALIVE`, `RETRY_ON_TIMEOUT` and `CLUSTER_REQUIRE_FULL_COVERAGE` have no ioredis option either. `ENABLE_OFFLINE_QUEUE`, `ENABLE_AUTO_PIPELINING` and `LAZY_CONNECT` are added.
4. **Config naming.** `HOST` and `REPLICA_HOST` replace `MASTER_HOST` and `SLAVE_HOST`. Optional values are an empty string or `0`, because the env loader coerces by the type of the default and a `null` default cannot be assigned. Times stay in seconds like ArchiPy.
5. **`PASSWORD` and `SENTINEL_PASSWORD` are non enumerable.** ArchiPy hides them with `SecretStr`. Here they are redefined in the constructor, so `JSON.stringify` and `util.inspect` omit them while the env loader still assigns them.
6. **Errors live in core.** `CacheError` and its four subclasses are in core `database.errors.ts`; a held lock throws `ResourceLockedError` (409) and a spent limit throws `RateLimitExceededError` (429). ArchiPy's trick of building a type that is also the original redis exception is not copied. The original is `cause`.
7. **Connect failures are reported by their reply.** A rejected `AUTH` surfaces from ioredis as a generic "Connection is closed." and the real reason only arrives as an `error` event. The adapter remembers the last event and uses it when `connect()` fails, so a wrong password maps to `CacheAuthenticationError`. A failed `connect()` leaves ioredis reconnecting, call `close()`.
8. **Single async adapter.** ArchiPy has sync and async twins. Node has one.
9. **Not ported.** RediSearch handles and vector search, the Redis array commands (`arset`, `arget`, `arlen`, `ardel`, `arring`), `getPipeline` beyond a typed command subset (the pipeline stays flat: `set`, `hset`, `zadd`, …), and the gRPC interceptors.
10. **Rate limiter and lock are additions in shape.** ArchiPy has a gRPC rate limit interceptor and no lock. The limiter follows ArchiPy's fixed window on `increx` with stacked windows, `failClosed`, trusted proxy handling and identity from the token subject. The HTTP interceptor and the lock helper are new.
11. **Cluster behaviour.** Multi key commands that ioredis would reject with `CROSSSLOT` (`keys.delete`, `keys.unlink`, `keys.exists`, `strings.mget`, `strings.mset`) are split per slot. `keys.scan` is refused in cluster mode, `keys.scanIter` and `keys.keys` visit every master. Transactions and `zunion`, `zinter`, `sunion` still need keys in one slot, as in Redis.
12. **Integration tests are gated on environment variables** and share one database, so the package script runs files serially (`--no-file-parallelism`). Gates: `ARCHINEST_TEST_REDIS_URL`, `ARCHINEST_TEST_REDIS_CLUSTER_NODES`, `ARCHINEST_TEST_REDIS_SENTINEL`, `ARCHINEST_TEST_REDIS_TLS_PORT` with `ARCHINEST_TEST_REDIS_TLS_DIR`.
13. **Root files touched.** `package.json` (workspace entry, lint paths) and `scripts/check-no-comments.mjs` (target paths) list the new package, which is the only way the shared lint and comment gates see it.
14. **Resources are composed, not mixed in.** ArchiPy builds one adapter from per-data-type mixins. `RedisPort` is an abstract class with `keys`, `strings`, `hashes`, `lists`, `sets`, `sortedSets`, `pubsub` and `cluster` properties, each an abstract port that is also a DI token, plus the connection methods. Method names are the Redis command names, so `redis.hashes.hset(...)`. `getPipeline()` stays flat on the aggregate, with its own typed subset.

Needed in core: none outstanding. `RedisConfigSection`, `RedisMode`, `stableStringify` and `@TtlCache` now live in core, and `BaseConfig` carries `REDIS`, so an application config no longer declares it.
| `@opentelemetry/api` | 1.10.0 | Peer dependency. Includes the logs API, so `@opentelemetry/api-logs` is not used |
| `@opentelemetry/sdk-node` | 0.303.0 | `NodeSDK`, always given explicit span processors, metric readers and log processors so it never auto-configures from env |
| `@opentelemetry/sdk-trace` | 3.2.0 | Replaces `sdk-trace-base` / `sdk-trace-node` in this release line |
| `@opentelemetry/sdk-metrics`, `sdk-logs`, `resources`, `core`, `propagator-b3` | 3.2.0 | |
| OTLP exporters (grpc, http, proto; traces, metrics, logs), `exporter-prometheus`, `instrumentation`, `instrumentation-http` | 0.303.0 | |
| `instrumentation-pg` / `-ioredis` / `-redis` / `-undici` / `-nestjs-core` / `-typeorm` | 0.80.0 / 0.75.0 / 0.75.0 / 0.37.0 / 0.74.0 / 0.27.0 | `typeorm` and `@prisma/instrumentation` 7.10.1 are optional peers loaded with `require` when present |
| `pino` / `pino-pretty` | 10.4.0 / 13.2.0 | `pino-pretty` optional |
| `nestjs-cls` | 7.1.0 | Same version as `@archinest/postgres-prisma` |
| `@grpc/grpc-js` | 1.14.7 | Needed to build gRPC metadata from configured headers |

### Deviations and decisions

1. **Individual instrumentations instead of `@opentelemetry/auto-instrumentations-node`.** The meta package pulls in dozens of instrumentations. The config lists what to enable (`OTEL__INSTRUMENTATIONS`), and typeorm and prisma are picked up only if installed.
2. **`instrumentation-nestjs-core` is off by default.** Since 0.74.0 it patches Nest 12, and with `TracingInterceptor` one HTTP request then gets three handler spans: two from the instrumentation and one from the interceptor. The interceptor stays the handler span, because it covers every transport, honours `EXCLUDED_URLS` and is what the features describe. It reads the server span from the HTTP instrumentation, not the active span, so `request.id`, `enduser.id` and `http.route` stay on it when `nestjs` is turned on.
3. **Sentry, Elastic APM, Grafana and Jaeger are reached through OTLP only.** `SENTRY_DSN` is turned into Sentry's OTLP intake URL and `x-sentry-auth` header for traces and logs (the documented format, checked against docs.sentry.io). Sentry has no OTLP metrics intake, so metrics are not exported to it. No `@sentry/node` dependency; exception capture and releases remain a Sentry SDK concern.
4. **Pushgateway metrics exporter, batch-size tuning, per-signal TLS files and attribute limits from ArchiPy's config are not ported.** `METRICS_EXPORTER` is `otlp` or `pull`. `StartObservabilityOptions` accepts custom processors and readers for anything else.
5. **`LOGS_EXPORTER` keeps ArchiPy's meaning.** `console` is stdout only (pino always writes there), `otlp` additionally emits OpenTelemetry log records from the same call, so redaction and level handling are shared and nothing is exported twice.
6. **No custom CLS id plumbing.** The request id is the `nestjs-cls` id (`ClsService.getId()`), set by a small middleware that also creates the context when none is active, so it works both with the module's own `ClsModule` and with the one `PostgresModule` registers (`registerCls: false`). A middleware is used instead of `ClsModule`'s `generateId` because the latter cannot be configured from outside when another module owns `ClsModule`.
7. **Health probes are not built on `@nestjs/terminus`.** The brief asked for an abstract `HealthIndicator` token and a controller factory, and the probes are about thirty lines. 503 responses use Nest's `ServiceUnavailableException` carrying the report, because `toErrorBody` in core strips `details` and rewrites the message of every status of 500 or above.
8. **Readiness failures throw Nest's `ServiceUnavailableException`, not core's `UnavailableError`.** Both answer 503, but `toErrorBody` hides the details of every 5xx `BaseError`, which would drop the health report from the response.
9. **No own errors.** SDK start failures throw core's `ConfigurationError` with `{ service }` as details and the original error as `cause`; exporter failures at runtime are not thrown, they go to the OpenTelemetry diagnostics channel.
10. **Gauge = synchronous `Gauge` instrument.** `GaugeMetric.set` uses `meter.createGauge`; `observableGauge` is available for callback style.
11. **Span status follows ArchiPy.** `BaseError` and `HttpException` below 500 are recorded (exception event, `error.type`) but leave the status unset.
12. **`oxlintrc.json` has one override.** `node/no-process-env` is off for `packages/observability/src/register.ts`, the only file that reads `process.env`; the lint and no-comments scripts also list the new package.
13. **ESM ordering.** `import '@archinest/observability/register'` as the first import works for CJS libraries (Nest, Express, pg, ioredis). Builtins and ESM-only libraries imported statically from the entry module are linked before `register` runs; use `node --import @archinest/observability/register` for those. Both paths are exercised by `test/otlp-wire.spec.ts`.

### Tests

- Unit tests use in-memory span, metric and log exporters through `@archinest/observability/testing`.
- `test/otlp-wire.spec.ts` runs a local OTLP receiver and child processes through the real `register` entry (needs `dist`).
- `test/collector.integration.spec.ts` ran against `otel/opentelemetry-collector-contrib` in Docker with a file exporter, over gRPC, `http/protobuf` and `http/json`, all three signals. `npm run test:integration -w @archinest/observability` starts and stops the container.
