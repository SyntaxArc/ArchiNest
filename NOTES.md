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

## @archinest/redis

Mirrors ArchiPy's Redis adapter and its cache helpers. Verified against Redis 7.4 in standalone, a one node cluster, sentinel with a replica, and TLS with mutual authentication, plus the full port contract over both RESP2 and RESP3.

| Component | Installed | Note |
| --- | --- | --- |
| `ioredis` | 6.0.0 | Latest stable. 5.11.1 is the last 5.x. Defaults to RESP3 with the legacy reply mapping, so replies keep their RESP2 shapes |
| Redis server for tests | 7.4-alpine | Lua scripting and `SET ... KEEPTTL` and `GETDEL` needed, so 6.2 or newer |

Deviations from ArchiPy and from the brief:

1. **Own `RedisMock`.** ArchiPy's mock subclasses the adapter over `fakeredis`. `ioredis-mock` peers `ioredis ^5` and runs Lua through an interpreter, so the mock is a native in-memory `RedisPort` instead. It adds no dependency, has an injectable clock and `advanceTime`, and is held to the adapter by one shared contract suite (`test/support/port-contract.ts`) that runs against the mock in every build and against a real server in the integration run.
2. **`increx` is a Lua script.** ArchiPy calls the native `INCREX` command, which needs Redis 8.8. The adapter registers a script with the same arguments and result (`[value, applied]`), which runs on any Redis with scripting. `deleteIfEquals` and `pexpireIfEquals` are two further scripts, behind port methods so the mock can offer them too.
3. **No connection pool.** ioredis multiplexes commands over one connection per client. `MAX_CONNECTIONS` has no equivalent and is not offered. `HEALTH_CHECK_INTERVAL`, `SOCKET_KEEPALIVE`, `RETRY_ON_TIMEOUT` and `CLUSTER_REQUIRE_FULL_COVERAGE` have no ioredis option either. `ENABLE_OFFLINE_QUEUE`, `ENABLE_AUTO_PIPELINING` and `LAZY_CONNECT` are added.
4. **Config naming.** `HOST` and `REPLICA_HOST` replace `MASTER_HOST` and `SLAVE_HOST`. Optional values are an empty string or `0`, because the env loader coerces by the type of the default and a `null` default cannot be assigned. Times stay in seconds like ArchiPy.
5. **`PASSWORD` and `SENTINEL_PASSWORD` are non enumerable.** ArchiPy hides them with `SecretStr`. Here they are redefined in the constructor, so `JSON.stringify` and `util.inspect` omit them while the env loader still assigns them.
6. **Errors extend `BaseError` directly.** Core's eight concrete errors have no 503, 504 or 429. The package subclasses `BaseError` (its constructor is protected for this) with the same code and status contract: `CacheError` and four subclasses, `LockNotAcquiredError` (409) and `RateLimitExceededError` (429). ArchiPy's trick of building a type that is also the original redis exception is not copied. The original is `cause`.
7. **Connect failures are reported by their reply.** A rejected `AUTH` surfaces from ioredis as a generic "Connection is closed." and the real reason only arrives as an `error` event. The adapter remembers the last event and uses it when `connect()` fails, so a wrong password maps to `CacheAuthenticationError`. A failed `connect()` leaves ioredis reconnecting, call `close()`.
8. **Single async adapter.** ArchiPy has sync and async twins. Node has one.
9. **Not ported.** RediSearch handles and vector search, the Redis array commands (`arset`, `arget`, `arlen`, `ardel`, `arring`), `getPipeline` beyond a typed command subset, and the gRPC interceptors.
10. **Rate limiter and lock are additions in shape.** ArchiPy has a gRPC rate limit interceptor and no lock. The limiter follows ArchiPy's fixed window on `increx` with stacked windows, `failClosed`, trusted proxy handling and identity from the token subject. The HTTP interceptor and the lock helper are new.
11. **Cluster behaviour.** Multi key commands that ioredis would reject with `CROSSSLOT` (`delete`, `unlink`, `exists`, `mget`, `mset`) are split per slot. `scan` is refused in cluster mode, `scanIter` and `keys` visit every master. Transactions and `zunion`, `zinter`, `sunion` still need keys in one slot, as in Redis.
12. **Integration tests are gated on environment variables** and share one database, so the package script runs files serially (`--no-file-parallelism`). Gates: `ARCHINEST_TEST_REDIS_URL`, `ARCHINEST_TEST_REDIS_CLUSTER_NODES`, `ARCHINEST_TEST_REDIS_SENTINEL`, `ARCHINEST_TEST_REDIS_TLS_PORT` with `ARCHINEST_TEST_REDIS_TLS_DIR`.
13. **Root files touched.** `package.json` (workspace entry, lint paths) and `scripts/check-no-comments.mjs` (target paths) list the new package, which is the only way the shared lint and comment gates see it.

Needed in core (not done, out of scope): none required. A shared 429 and 503 error in the taxonomy would let the package drop item 6, and `BaseConfig` could carry a `REDIS` field if the maintainers want it by default (applications add it today with `REDIS = new RedisConfigSection()`).
