# ArchiNest architecture

ArchiNest is ArchiPy's architecture expressed in NestJS. The rule that governs every decision: if Nest already has a primitive, ArchiNest configures it and does not wrap it.

## Vocabulary

The tree is layer-first. A domain is a path segment under a layer, never a top-level folder.

| Directory | Role | ArchiPy |
| --- | --- | --- |
| `configs/` | Configuration and DI wiring | `configs/` |
| `configs/containers/` | One Nest module per domain | `containers.py` |
| `models/` | Data structures: dtos, entities, errors, types | `models/` |
| `repositories/{domain}/` | Data access orchestration | `repositories/` |
| `repositories/{domain}/adapters/` | Infrastructure boundary | `adapters/` under repositories |
| `logics/{domain}/` | Business rules and the unit of work | `logics/` |
| `controllers/{domain}/v{n}/` | Thin versioned transport | `services/` |
| `helpers/` | Pure utilities, decorators, interceptors | `helpers/` |
| `features/` | Acceptance tests at the project root | `features/` |

The one deliberate rename is `services/` to `controllers/`. The word service means business logic to a Nest developer and transport to an ArchiPy developer. Nothing in ArchiNest is named service, so nothing needs disambiguating.

## Call flow

```
controllers -> logics -> repositories -> adapters -> library
```

Nothing points upward. The single permitted cross-domain edge is logic to logic. A logic may never call another domain's repository.

## Import rules

| Rule | Statement | Enforced by |
| --- | --- | --- |
| R1 | `models/` imports nothing from repositories, logics or controllers | boundaries policy |
| R2 | `controllers/` imports logics, never repositories | boundaries policy |
| R3 | `logics/` imports repositories of its own domain only, and other domains' logics | boundaries policy with a captured domain |
| R4 | `repositories/` imports neither logics nor controllers, nor another domain's repositories | boundaries policy |
| R5 | Only `repositories/*/adapters` and `configs/` may import Prisma, TypeORM, ioredis or the ArchiNest packages for them as a value; `models/entities/` may import TypeORM, because an entity is the ORM class as in ArchiPy | `no-restricted-imports` with type imports allowed |
| R6 | `logics/` import no HTTP exceptions or transport types | `no-restricted-imports` |
| R7 | `helpers/` construct no adapters and perform no I/O | boundaries policy and `no-restricted-imports` |
| R8 | No `process.env` outside `configs/` | `node/no-process-env` |
| R9 | `@Transactional()` appears only in `logics/` | `no-restricted-imports` on the name `Transactional` |
| R10 | No circular dependencies, including type-only cycles | `import/no-cycle` with `ignoreTypes: false` |
| R11 | No string or symbol DI tokens and no `ModuleRef` outside adapters | local `archinest/no-string-di-token` rule and `no-restricted-imports` |

Unclassified files fail through `boundaries/no-unknown-files`. Import order is enforced as builtin, external, `@archinest/*`, `@/` alias, relative.

### The gap no static tool closes

Nest's DI escape hatches defeat every import analyzer. `@Inject('TOKEN')`, `ModuleRef.get()` and computed dynamic `import()` let one domain obtain another's repository with no import statement crossing the boundary. R11 narrows this for string and symbol tokens and `ModuleRef`. Computed dynamic `import()` is not caught. At runtime, module encapsulation closes the rest: a domain module exports only its logic, so no other module can inject its repository.

### Self-testing fixtures

`packages/lint-config/fixtures/clean` must lint with zero diagnostics. `packages/lint-config/fixtures/violations` holds one file per rule, and `expectations.json` lists the rule code and message fragment each file must trigger. The check fails when a violating file stops failing, when an unexpected file starts failing, or when the clean fixture reports anything. This turns a silently broken preset into a failed build. Run it with `npm run check -w @archinest/lint-config`; it also runs as part of `npm test`.

Silent-failure traps the fixtures guard against: oxlint `plugins` overwriting defaults, `no-unknown-files` left as a warning, `import/no-cycle` ignoring types, element order, and the alpha `jsPlugins` API changing under an unpinned version.

## The unit of work

`@Transactional()` and the `TransactionRunner` abstract class live in `@archinest/core`. They know nothing about databases.

```
@Transactional()  ->  TransactionRunner.run(work, options)  ->  PostgresTransactionRunner  ->  TransactionHost.withTransaction
```

The decorator is a legacy method decorator. It adds a property injection for `TransactionRunner` on the class prototype and wraps the method, so any provider class with a decorated method receives the runner from the container without a constructor parameter. When no runner is provided it throws a clear error at call time.

`PostgresTransactionRunner` and `TypeOrmTransactionRunner` map the seven propagation modes onto `@nestjs-cls/transactional`. The default is `required`: reuse the open transaction, create one only if none exists. A logic calling another logic therefore never opens a second transaction. Repositories resolve the ambient client through `PostgresAdapter.client`, which returns the open transaction client or the plain client when none is open.

Several databases are told apart by name. A module registered with `name: 'reports'` provides its own adapter and runner under tokens derived from the name, and `@Transactional('reports')` asks for that runner. Without a name, `@Transactional()` uses the default database.

The transactional wrapper is confined to the SQL packages, so a change in the upstream package or in an ORM only touches them.

## Configuration

`BaseConfig` has three settings of its own, `APP_NAME`, `ENVIRONMENT` and `LANGUAGE`, and one field per section: `AUTH`, `DATETIME`, `ELASTIC`, `EMAIL`, `FILE`, `GRPC`, `GRPC_RATE_LIMIT`, `HTTP`, `KAFKA`, `KEYCLOAK`, `LOGGING`, `MINIO`, `MYSQL`, `OTEL`, `PAGINATION`, `PARSIAN_SHAPARAK`, `POSTGRES`, `REDIS`, `SAMAN_SHAPARAK`, `SCYLLADB`, `SQLITE`, `STARROCKS`, `TEMPORAL` and `VAULT`. An application extends it and overrides `customize()`. Every section is valid with its defaults, so an application that does not use a section never sets it; `validate()` only checks that the values in a section are consistent with each other. Field names are ArchiPy's, so one `.env` serves a Python and a Node service.

There is one global instance, as in ArchiPy. `ConfigModule.forRoot(AppConfig)` loads it, calls `BaseConfig.setGlobal` and provides it under `BaseConfig`, `AppConfig` and the `ConfigService` of `@nestjs/config`. Every module, adapter and helper of the library that is given no section reads its own from there. That is why `imports: [ElasticsearchModule]` is a complete import, and why `forRoot` holds only what a configuration cannot: entities, a generated client, guards, or the section of a second server.

A module must not read the global instance while its file is evaluated, because `ConfigModule.forRoot` may still be waiting for Vault. A plain `@Module` therefore declares factory providers that inject `GLOBAL_CONFIG`, an optional dependency on `BaseConfig`, and pass it through `resolveConfig`. A module that has to know the configuration before Nest creates providers awaits `readyConfig`.

`AppConfig.load(sources)` does four things in order: instantiate the class with its defaults, read the sources, apply `SECTION__FIELD` values and validate, then call `customize()`. The sources are, from weakest to strongest, `.env`, the environment, a settings file, the `archinest` object of `package.json`, Vault and secret files. Values are coerced by the type of the default. Unknown fields inside a known section, unparsable numbers and booleans, and values rejected by a section's `validate()` are collected and thrown together as one `ConfigError`. Variables whose first segment is not a section are ignored, so ambient variables never break startup. When `env` is passed, nothing is read from the machine, which keeps tests isolated.

Vault is one of the sources, read when `VAULT__ENABLED` is true. Reading it is asynchronous, so `load` refuses and `loadAsync` or `ConfigModule.forRoot` takes its place. It lives in core because it needs no SDK. The `@archinest/vault` package is the adapter an application uses at run time.

## Entities, errors and DTOs

Five entity bases replace ArchiPy's combinations: `BaseEntity`, `UpdatableEntity`, `DeletableEntity`, `ArchivableEntity` and `ArchivableDeletableEntity`. Admin and manager columns are interfaces in core, schema fragments for Prisma and base classes for TypeORM. An entity is built by an adapter from a full row on the write path. Read paths return response DTOs, so an entity is never built from a partial select.

ArchiPy's errors are ported, split into one file per concern as ArchiPy does. Each error declares its defaults as statics, like ArchiPy's `ClassVar`s: `code`, `httpStatus`, `grpcStatus`, `messageEn` and `messageFa`. `BaseError` reads them from `new.target`, so a concrete error has no constructor unless it takes extra typed input. `options.message` and `options.code` still override per instance. ArchiPy is flat; ArchiNest keeps the database, cache, authentication and validation families so a caller can catch a group with `instanceof`.

```ts
class UserAlreadyExistsError extends AlreadyExistsError {
  static override readonly code: string = 'USER_ALREADY_EXISTS';
}
```

A domain error subclasses the closest one and overrides what differs. Adapters map driver errors to domain errors and keep the original as `cause`. Logics throw domain errors. Controllers never catch.

Error localisation happens at the edge. An error class carries its message in English and in Persian, `messageEn` and `messageFa`, as ArchiPy's `message_en` and `message_fa`. `DomainExceptionFilter` maps a `BaseError` to `{ statusCode, code, message, details? }`; `ApplicationExceptionFilter` does the same for anything thrown, leaving Nest's `HttpException` answers as they are. The language is `LANGUAGE` of the global configuration, or the `language` option of the filter, which may be a function of the request. For `FA`, the default, the message is the `messageFa` of the error's class, filled with the details in Persian digits; a class that declares none uses the one of its parent. Server errors never expose their message or details.

`AppUtils.createHttpApp` assembles the HTTP application from the `HTTP` section and installs `ApplicationExceptionFilter` with `LANGUAGE`, the validation pipe and the interceptor that turns a failure inside a server-sent event stream into an error event. CORS differs from ArchiPy on purpose: credentials are off by default, and the section is rejected when they are combined with an origin list or expression that matches any origin.

`BaseDto` gives DTO classes `from`, `validate`, `toPlain` and `toJSON`. `DTO_VALIDATION_DEFAULTS` holds the options to hand to Nest's `ValidationPipe`. `PaginationDto`, `SortDto`, `FilterDto` and `SearchInputDto` bind a search request from HTTP and implement the same interfaces the SQL adapters accept. Field rules (positive integers, `pageSize` at most 100) run in `ValidationPipe`; the item limit, `PAGINATION__MAX_ITEMS` of the global configuration and 10000 without one, is checked by `PaginationDto.validate`, `SearchInputDto.validate` and every adapter `search`, which raise `OutOfRangeError` past it.

## Library architecture

The application tree above is what a service built on ArchiNest looks like. This section is how the library itself is organised. It follows ArchiPy's own source tree, and the reasoning is in [docs/architecture-review.md](docs/architecture-review.md).

### Package taxonomy

| Package | Owns | ArchiPy |
| --- | --- | --- |
| `@archinest/core` | Everything that needs no driver: config sections and the Vault settings source, the error taxonomy with its English and Persian messages, entity and DTO bases, the SQL search contract, pure helpers, `AppUtils`, `@Transactional()`, the exception filters | `archipy` |
| `@archinest/postgres-prisma`, `@archinest/postgres-typeorm` | The Postgres adapter and transaction runner for one ORM. Both implement core's search contract (`SearchQuery` in, `SearchResult` out) and its error mapping | `packages/postgres` |
| `@archinest/sqlite`, `@archinest/mysql`, `@archinest/starrocks` | One SQL variant each: data source options and a module over the TypeORM adapter | `packages/sqlite`, `packages/mysql`, `packages/starrocks` |
| `@archinest/redis` | The Redis adapter, mock and error mapping | `packages/redis` |
| `@archinest/elasticsearch`, `@archinest/kafka`, `@archinest/minio`, `@archinest/vault` | The adapter and error mapping for that service | the package of the same name |
| `@archinest/email` | The SMTP adapter | `adapters/email` |
| `@archinest/keycloak` | The Keycloak adapter, mock, error mapping and Nest auth guards | `packages/keycloak` |
| `@archinest/parsian-ipg`, `@archinest/saman-ipg` | The payment gateway adapters | the package of the same name |
| `@archinest/grpc` | Interceptors, error mapping, metrics, rate limiting and helpers for Nest gRPC microservices. The Keycloak guard is a separate entry point, `@archinest/grpc/keycloak`, so the package does not need Keycloak unless it is used | `helpers/interceptors/grpc`, `helpers/errors/grpc` |
| `@archinest/observability` | The OpenTelemetry SDK bootstrap, logger, tracing and health wiring; the `OTEL` config section lives in core | `helpers/utils/_otel` |
| `@archinest/lint-config` | The architecture lint preset | — |

The test for placement: if a symbol can be used without the driver or SDK installed, it belongs in core. A Keycloak error class, the Keycloak config section and the JWT utilities are all usable without a Keycloak connection, so they live in core. Core may depend on small, dependency-free libraries such as `jose`, never on a driver or SDK.

Each symbol has exactly one import path. When a symbol moves to core, the extra stops exporting it. The SQL variants are the stated exception: `@archinest/sqlite`, `@archinest/mysql` and `@archinest/starrocks` are thin packages over the TypeORM adapter and re-export its adapter, runner, tokens and error mapping, so that an application of one variant imports from one package.

### Core layout

```
packages/core/src/
├── index.ts
├── configs/
│   ├── base.config.ts               BaseConfig composes every section and holds the global instance
│   ├── config.module.ts             ConfigModule, resolveConfig and readyConfig
│   ├── config-sources.ts            reads .env, the environment, files, package.json, Vault and secrets
│   ├── env-loader.ts                applies the values to the sections and validates them
│   ├── config-template.ts           writes a .env template
│   ├── sections/                    one file per section
│   └── vault/                       the Vault settings source and its client
├── adapters/
│   └── base/
│       └── sql/                     driver-free SQL base, mirrors ArchiPy's adapters/base/sqlalchemy/
│           ├── search.types.ts      Filter, Sort, Pagination, SearchQuery, SearchResult
│           ├── search.validation.ts validateFilter, validatePagination, paginationOffset, escapeLike
│           ├── count.ts             count strategies for large result sets
│           ├── in-memory-search.ts  matchesFilter, sortRows, searchInMemory
│           └── sql-state.ts         classifySqlState: PostgreSQL SQLSTATE to a core error class
├── models/
│   ├── dtos/                        base, pagination, sort, filter, search, range and adapter DTOs
│   ├── entities/
│   ├── types/
│   └── errors/                      base.error.ts plus one file per concern
├── helpers/
│   ├── app/                         AppUtils, CORS and HTTP middleware
│   ├── decorators/                  retry, timeout, timing, deprecation, singleton, TtlCache
│   ├── errors/                      capture, mapping, validation, localisation, OpenAPI responses
│   └── utils/                       datetime, string, file, JWT, password, TOTP, TLS, HTTP and JSON helpers
├── transactions/                    @Transactional() and its database variants, TransactionRunner
└── filters/                         DomainExceptionFilter, ApplicationExceptionFilter, SSE errors
```

### Extra package layout

Every extra package has the same shape. ArchiPy's `ports.py`, `adapters.py`, `mocks.py` and `error_mapping.py` become folders or files at the top, and an infrastructure with many API areas is split into one folder per area.

```
packages/{name}/src/
├── index.ts                         the entire public API
├── {name}.module.ts                 forRoot, forRootAsync, forTesting
├── ports/                           abstract classes, used as DI tokens
├── adapters/                        the real implementations
├── mocks/                           in-memory implementations of the same ports
├── protocols/{protocol}/            optional: one folder per wire protocol
├── resources/{resource}/            optional: one folder per API area
│   ├── {resource}.port.ts
│   ├── {resource}.adapter.ts
│   ├── {resource}.mock.ts
│   └── {resource}.types.ts
├── nest/                            guards, decorators, interceptors for the package
└── internal/                        connection, error mapping, shared helpers — never exported
```

Rules:

- No folder holds more than about ten source files. When one does, it is split by area.
- No source file grows past about 300 lines. A large adapter is split by resource, not by line count.
- A large adapter is written as one part per resource, each with its own port. Redis joins the parts the way ArchiPy does, with mixins, so every command is a method of the adapter: `redis.get(key)`, `redis.hset(name, mapping)`. Keycloak keeps one property per resource, `keycloak.users.create(…)`, because its methods are named after the action and not after a command. Each resource port is its own DI token, so a repository adapter can depend on only the area it uses.
- A package may also have capability folders built only on its own ports, such as Redis's `cache/`, `lock/` and `rate-limit/`. They sit beside `resources/`, depend on the aggregate port, and are exported from `index.ts` like any other feature.
- `internal/` replaces ArchiPy's underscore-prefixed `_base`, `_connection` and `_resources`. Nothing under `internal/` is exported from `index.ts`.
- SQL packages are the one exception to `internal/` for error mapping. `@archinest/postgres-prisma` and `@archinest/postgres-typeorm` keep `mapPrismaError`, `isPrismaError`, `mapTypeOrmError` and `isDatabaseError` in `adapters/` and export them, because applications issue driver calls through `postgres.client`, `manager` and `repository()` outside the adapter and must map what escapes.
- Unit specs sit beside their source. Integration specs and test servers live in `test/`.

### Reference implementation: `@archinest/keycloak`

`@archinest/keycloak` is the first package on this layout. It mirrors ArchiPy's `packages/keycloak`, which has `_protocols/{oidc,uma,authzen}` and `_resources/{users,roles,groups,…}`.

```
packages/keycloak/src/
├── index.ts
├── keycloak.module.ts
├── ports/
│   └── keycloak.port.ts             KeycloakPort: oidc, users, sessions, roles, …
├── adapters/
│   └── keycloak.adapter.ts          KeycloakAdapter composes the protocol and resource adapters
├── mocks/
│   ├── keycloak.mock.ts             KeycloakMock composes the resource mocks
│   ├── mock-store.ts                shared in-memory realm state
│   └── mock-tokens.ts               signs test tokens the real verifier accepts
├── protocols/
│   ├── oidc/                        tokens, logout, introspection, userinfo, JWKS, discovery, permission requests
│   ├── uma/
│   └── authzen/
├── resources/                       one folder per admin API area, among them
│   ├── users/  sessions/  groups/  required-actions/  attack-detection/
│   ├── roles/  roles-by-id/  role-mappings/
│   ├── clients/  client-scopes/  protocol-mappers/  scope-mappings/
│   ├── realms/  organizations/  identity-providers/
│   ├── authentication-flows/  authenticators/
│   ├── authorization/  authorization-objects/  authorization-policies/
│   └── components/  client-certificates/  client-initial-access/  client-registration-policy/
├── nest/
│   ├── keycloak-auth.guard.ts
│   ├── roles.guard.ts
│   ├── auth.decorators.ts           Public, Roles, AllRoles, Scopes, CurrentUser and the rest
│   ├── authenticated-user.ts
│   ├── ownership.ts
│   ├── resource-owner.ts
│   ├── remote-cache.ts
│   └── token-extractor.ts
└── internal/
    ├── keycloak.connection.ts       HTTP transport, TLS, retries, admin token
    ├── admin-requests.ts
    ├── client-directory.ts
    ├── payload.ts
    └── error-mapping.ts             Keycloak and HTTP failures to core errors
```

Moved to core:

| Symbol | From | To |
| --- | --- | --- |
| `KeycloakConfigSection` | `keycloak/src/keycloak.section.ts` | `core/src/configs/sections/keycloak.section.ts` |
| `AuthConfigSection` | `keycloak/src/security/auth.section.ts` | `core/src/configs/sections/auth.section.ts` |
| `Keycloak*Error` classes | `keycloak/src/keycloak.errors.ts` | `core/src/models/errors/keycloak.errors.ts` |
| `InvalidTokenError`, `TokenExpiredError` | `keycloak/src/security/auth.errors.ts` | `core/src/models/errors/auth.errors.ts` |
| `InvalidPasswordError` | `keycloak/src/security/auth.errors.ts` | `core/src/models/errors/validation.errors.ts` |
| `JwtUtils`, `PasswordUtils`, `TotpUtils` | `keycloak/src/security/` | `core/src/helpers/utils/` |

`BaseConfig` gains `KEYCLOAK` and `AUTH` fields, as ArchiPy's `BaseConfig` carries every section.

The public API changes from a flat adapter to composed resources:

| Before | After |
| --- | --- |
| `keycloak.getToken(u, p)` | `keycloak.oidc.getToken(u, p)` |
| `keycloak.verifyToken(t)` | `keycloak.oidc.verifyToken(t)` |
| `keycloak.createUser(input)` | `keycloak.users.create(input)` |
| `keycloak.assignRealmRoles(id, roles)` | `keycloak.roleMappings.assignRealmRoles(id, roles)` |
| `keycloak.getUserSessions(id)` | `keycloak.sessions.listForUser(id)` |

## Testing

ArchiNest has two test layers. The first is unit and integration specs written with Vitest. They sit next to the sources as `*.spec.ts` and in `packages/*/test`, run with `npm test`, and need no Docker. `npm run verify` builds, lints, typechecks and runs this layer.

The second is the acceptance layer in `features/` at the project root. It is ArchiPy's test layer ported to TypeScript: Gherkin features run by `@cucumber/cucumber`, every feature file and step file named after its ArchiPy counterpart, with ArchiPy's scenario titles and step wording wherever ArchiNest has the functionality and the ArchiNest-only scenarios after them. ArchiPy has no other tests, while here the features are an addition to the specs and replace none of them. The root of `features/` holds the same helper modules as ArchiPy's (`environment`, `scenario_context`, `test_containers`, `test_entity`, `test_entity_factory`, `test_helpers`, `test_helpers_otel`, `shared_telemetry_stack`, `test_servers`) and the step files sit in `features/steps/<area>_steps.ts`. Implementations are compared through an `adapter_type` outline column, as ArchiPy does for the Redis mock and container. Tags such as `@needs-postgres` start the matching container on demand through testcontainers, as ArchiPy's `needs-*` tags do. `npm run test:features` runs `scripts/features-parallel.mjs`, a port of ArchiPy's `behave_parallel.py` that starts one Cucumber process per feature with a general job limit and a lower one for the features that need heavy containers (Keycloak, the Redis cluster, APM Server, StarRocks), longest feature first, and `npm run test:coverage` merges the V8 coverage of those processes into one `c8` report over `packages/*/src`. The `tests` workflow follows ArchiPy's `tests.yml`: a `changes` job with path filters per feature group and a shared filter, a `dependencies` job, a features matrix of groups by Node 22 and 24 with the core group defined by exclusion, separate unit and integration jobs, a coverage job on push, and a `tests` job that aggregates the results. Each feature states in its description where ArchiNest behaves differently from ArchiPy. `features/README.md` describes the layout, the tags and the container lifecycle.

## What is deliberately absent

No `BaseService`, `BaseController`, `BaseRepository` or generic `Repository<T>`. No CQRS, event bus or Result type. No wrappers around Nest's own decorators. No i18n message pair on error classes, because translation belongs at the edge.

## Known limits

- oxlint `jsPlugins` is alpha and outside semver. Pin `oxlint` exactly.
- The generated Prisma client is a separate import path per application, so R5 cannot name it. Applications add their generated path to the restricted patterns of their own config if they want the same guarantee.
- `eslint-plugin-boundaries` matches only imports it can resolve. The TypeScript resolver handles `.js` extensions and the `@/` alias from the nearest `tsconfig.json`.
