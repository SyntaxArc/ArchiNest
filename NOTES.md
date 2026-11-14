# Implementation notes

## Version matrix

| Component | Proposal | Installed | Note |
| --- | --- | --- | --- |
| Node | 22 LTS | 22.23.4 | |
| NestJS | 12.1.0 | 12.5.0 | Newer 12.x exists and installs cleanly |
| TypeScript | 6.0.2 | 6.0.3 | Latest on npm is 7.0.2; held at 6 as the proposal requires |
| Prisma and client | 7.10.x | 7.10.1 | `latest` CLI is `8.0.0-rc`; pinned |
| `@prisma/adapter-pg` | | 7.10.1 | Driver adapter used by the spike and integration test |
| `@nestjs-cls/transactional` | | 4.0.2 | |
| `@nestjs-cls/transactional-adapter-prisma` | 2.0.0 | 2.0.2 | Peers: prisma and client `> 4 < 9` |
| `nestjs-cls` | | 7.0.2 | |
| oxlint | pinned exactly | 1.93.0 | |
| `eslint-plugin-boundaries` | 7.2.0 | 7.2.0 | 7.4.3 exists, 7.2.0 kept as proposed |
| `eslint-plugin-import-x` | | 4.18.1 | Loaded as a JS plugin under the alias `import-order` |
| `eslint-import-resolver-typescript` | | 4.4.5 | Needed to resolve `.js` imports to `.ts` and the `@/` alias |
| `oxlint-tsgolint` | | 7.0.2007 | Type-aware rules |
| Vitest | | 5.1.0 | With `unplugin-swc` for decorator metadata |

## Smoke-test spike

Run first, against a real Postgres 17 container, before any package code. A throwaway project with a generated Prisma client (`prisma-client` generator, ESM output, `importFileExtension = "js"`), the `@prisma/adapter-pg` driver adapter, `ClsModule` with `ClsPluginTransactional` and `TransactionalAdapterPrisma`, and a hand-written legacy `@Atomic()` decorator over an abstract runner token.

| Question | Result |
| --- | --- |
| TypeScript 6.0.3 compiles Nest 12.5, Prisma 7.10.1 generated client and the transactional packages with `nodenext`, `strict`, `verbatimModuleSyntax` | Yes, zero errors |
| Compiled output runs as native ESM on Node 22 | Yes |
| Legacy method decorator with `experimentalDecorators` and `emitDecoratorMetadata` works for a custom `@Atomic()` | Yes. Property injection of the runner token on the prototype resolves through Nest DI |
| Nested `@Atomic()` reuses the outer transaction | Yes. An inner write was rolled back when the outer method threw; count was 0 afterwards, 2 after a successful commit |
| Transactional context outside an HTTP request | Works when wrapped in `ClsService.run`; `PostgresAtomicRunner` does this itself when no context is active |
| `oxlint --type-aware` with TypeScript 6 | Works with `oxlint-tsgolint` 7.0.2007; floating promises are reported |

The spike was removed once the same assertions existed as `packages/postgres/test/postgres.integration.spec.ts`.

## Deviations from the proposal

1. **Nest 12.5.0, TypeScript 6.0.3, transactional adapter 2.0.2.** Newer patch or minor releases than the proposal named. Nothing needed an older version.
2. **`PrismaService` is a wrapper, not a subclass of `PrismaClient`.** In Prisma 7 the generated client lives in the application, so a library cannot extend it. `PrismaService<TClient>` holds the client the application constructs and owns the connect and disconnect lifecycle (`OnModuleInit`, `OnApplicationShutdown`). `PostgresModule.forRoot` and `forRootAsync` take that client.
3. **`PostgresAdapter` exposes the ambient client.** It is the analogue of ArchiPy's session registry lookup: `.client` returns the open transaction client, or the plain client outside a transaction.
4. **`PrismaClientRef` abstract class** is the class token handed to the transactional adapter, so no string or symbol token is exposed. It resolves to the same client as `PrismaService.client`.
5. **`PostgresModule` is global and registers `ClsModule`.** `AtomicRunner` has to be visible to every logic, and the transactional plugin is a child of `ClsModule`. An application with its own `ClsModule.forRoot` must reuse the transactional plugin instead of registering two.
6. **Config loader lives in core without `@nestjs/config`.** `buildConfig` is a plain function so core carries no extra dependency. Applications pass it to `ConfigModule.forRoot({ load })` and register the class as a provider as in section 9c. `.env` loading stays with `@nestjs/config`.
7. **Propagation option on `@Atomic()`.** The proposal only required the decorator and token. `AtomicOptions.propagation` is a thin string union mapped onto the seven `@nestjs-cls/transactional` modes. It adds no new behaviour.
8. **Errors take `details` first.** `new UserAlreadyExistsError({ email })`, matching the proposal's example. The code override and cause go in the second argument.
9. **Preset settings are not inherited by oxlint `extends`.** oxlint 1.93 inherits `rules`, `jsPlugins` and `overrides` through `extends` but drops `settings`. The preset therefore works two ways: pass it directly with `-c`, or run `archinest-lint-config` to write an extending config with the boundaries settings copied in. Verified by execution.
10. **Override globs in the preset are `**/src/...`.** oxlint resolves `overrides[].files` relative to the config file, so a bare `src/...` glob in a preset inside `node_modules` never matched. This was a silent failure found while building the fixtures.
11. **Adapter element is listed first with `exclusive`.** In `eslint-plugin-boundaries` 7.2 descriptor matches accumulate and the adapter path also matches the repository pattern. Listing the adapter first with `exclusive: true` stops evaluation. The proposal's ordering (non-domain elements first) is kept, and adapter is added to it.
12. **Element `mode` is not used.** It is deprecated in 7.x. `partialMatch: false` is used instead and patterns carry the capture groups as `(*)`. Entry files (`src/*.ts`) are a `boundaries/files` category rather than an element.
13. **R5 uses `no-restricted-imports` instead of a boundaries module policy.** The module selector (`origin: external`, `dependency: { kind: value }`) did not fire in 7.2.0 under oxlint, tried with several shapes. `no-restricted-imports` with `allowTypeImports` gives the intended value-only restriction. `configs/` is exempt because the application wires the client there, and `@archinest/postgres` is imported by `app.module` and container modules.
14. **R9 and R11 are import-based.** `@Atomic` is blocked by import name outside logics, `ModuleRef` by import name outside adapters. Both can be defeated by aliasing through a re-export; the fixtures document the covered cases.
15. **`typescript/consistent-type-imports` is not enabled.** With `emitDecoratorMetadata`, constructor parameter types must be value imports and that rule reports them. `verbatimModuleSyntax` plus `import-order/consistent-type-specifier-style` cover the intent.
16. **No rule enforces explicit return types or relative-within-layer imports.** Both are listed in section 11. oxlint 1.93 has no rule for the first that is usable without false positives on Nest classes, and the second has no reliable static definition of a layer boundary beyond what boundaries already checks. They remain conventions.
17. **Violations fixture lives in `packages/lint-config/fixtures/violations`** as in the library tree, alongside a `clean` fixture that must pass.
18. **Integration test is gated.** It needs Postgres and a generated client, so it runs only when `ARCHINEST_TEST_DATABASE_URL` is set. `npm run test:integration` prepares the client and schema first.

## Not done, by scope

Everything under "Not in v0.1" in the proposal, plus the starter application, which is a separate repository.

## @archinest/typeorm

TypeORM alternative to `@archinest/postgres`, built from the same pieces: `@nestjs-cls/transactional` with its TypeORM adapter beneath core's `AtomicRunner`.

### Versions

| Component | Installed | Note |
| --- | --- | --- |
| `typeorm` | 1.1.3 | Peer `>=1.1.0 <2`. 1.x ships an ES module build (`index.mjs`) next to CommonJS |
| `@nestjs-cls/transactional-adapter-typeorm` | 2.0.2 | Peers: typeorm `^0.3.2 \|\| ^1.0.0`. CommonJS only |
| `pg` | 8.23.1 | Dev dependency, the user installs the driver |

### Verified by execution

Integration suite against `postgres:17-alpine` (32 tests), plus `npm run test:esm -w @archinest/typeorm`.

| Question | Result |
| --- | --- |
| Nested `@Atomic()` reuses the outer transaction | Yes. Outer and inner read the same `pg_current_xact_id()`; `requires-new` reads a different one |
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
5. **`create` is `INSERT`, not `save`.** `save` on an entity with a key would upsert and hide a duplicate. The adapter's contract is that a duplicate is `AlreadyExistsError`. `update` is load, merge, save, to keep `updatedAt` and subscribers.
6. **Count threshold as a bounded count.** ArchiPy returns the planner estimate above `COUNT_THRESHOLD`. Here a `COUNT(*)` over the key query limited to `threshold + 1` decides whether the total is exact, and only then is `EXPLAIN (FORMAT JSON)` read for the estimate. Postgres family only; other drivers count exactly. ArchiPy's in-process count cache is not ported.
7. **Filters are declarative and the field is checked against entity metadata.** ArchiPy builds conditions from SQLAlchemy columns in the caller's code. In Nest the field usually arrives as a string from a request, so it is resolved through `metadata.findColumnWithPropertyPath` and rejected when unknown.
8. **`TypeOrmAdapterPort` is the narrow contract,** not the whole adapter. Query builders, raw SQL and the manager stay on `TypeOrmAdapter`, because an in-memory fake of a query builder would be a second ORM.
9. **The runner maps errors** that escape the unit of work, which is the only place a deferred constraint violation at `COMMIT` can be caught. Only errors recognised as database errors are converted. Network codes without a driver marker (`ECONNRESET`, `EPERM`) are left alone there but mapped inside `guard`.
10. **Health `check()` returns `{ [key]: { status, latencyMs, code?, message? } }` and never throws.** It is shaped for a `@nestjs/terminus` indicator but does not depend on terminus. It runs on its own query runner. Messages are fixed strings so a failed health endpoint cannot leak host names or credentials.
11. **`TypeOrmModule` is global and registers `ClsModule`,** for the same reason as `PostgresModule` (deviation 5 above). An application cannot import both modules; they both provide `AtomicRunner`.
12. **The data source is initialized in the provider factory,** not in `onModuleInit`, so providers that use the database in their own init hooks cannot run before the connection exists. The service still destroys it in `onApplicationShutdown`.
13. **Root workspace edits** were limited to adding `packages/typeorm` to `workspaces`, the lint and no-comments targets, and a `test:integration:typeorm` script.
