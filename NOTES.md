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

## Observability (`@archinest/observability`)

Built from ArchiPy's observability and health-check tutorials. OpenTelemetry providers come from the `OTEL__*` config section, not from SDK environment auto-configuration. The SDK's own `OTEL_*` variables are honoured only with `OTEL__USE_STANDARD_ENV=true`, and only for settings still at their defaults.

### Versions

| Component | Installed | Note |
| --- | --- | --- |
| `@opentelemetry/api` | 1.10.0 | Peer dependency. Includes the logs API, so `@opentelemetry/api-logs` is not used |
| `@opentelemetry/sdk-node` | 0.301.2 | `NodeSDK`, always given explicit span processors, metric readers and log processors so it never auto-configures from env |
| `@opentelemetry/sdk-trace` | 3.1.1 | Replaces `sdk-trace-base` / `sdk-trace-node` in this release line |
| `@opentelemetry/sdk-metrics`, `sdk-logs`, `resources`, `core`, `propagator-b3` | 3.1.1 | |
| OTLP exporters (grpc, http, proto; traces, metrics, logs), `exporter-prometheus`, `instrumentation`, `instrumentation-http` | 0.301.2 | |
| `instrumentation-pg` / `-ioredis` / `-redis` / `-undici` / `-nestjs-core` / `-typeorm` | 0.78.0 / 0.73.0 / 0.73.0 / 0.35.1 / 0.72.1 / 0.25.0 | `typeorm` and `@prisma/instrumentation` 7.10.1 are optional peers loaded with `require` when present |
| `pino` / `pino-pretty` | 10.4.0 / 13.2.0 | `pino-pretty` optional |
| `nestjs-cls` | 7.0.2 | Same version as `@archinest/postgres` |
| `@grpc/grpc-js` | 1.14.7 | Needed to build gRPC metadata from configured headers |

### Deviations and decisions

1. **Individual instrumentations instead of `@opentelemetry/auto-instrumentations-node`.** The meta package pulls in dozens of instrumentations. The config lists what to enable (`OTEL__INSTRUMENTATIONS`), and typeorm and prisma are picked up only if installed.
2. **`instrumentation-nestjs-core` does nothing on Nest 12.** Its declared range is `>=4 <12`. `TracingInterceptor` creates the handler span instead. Verified by running a Nest 12.5 app through `register` with debug logging: no patch is applied for `@nestjs/core`, while http, pg and undici are.
3. **Sentry, Elastic APM, Grafana and Jaeger are reached through OTLP only.** `SENTRY_DSN` is turned into Sentry's OTLP intake URL and `x-sentry-auth` header for traces and logs (the documented format, checked against docs.sentry.io). Sentry has no OTLP metrics intake, so metrics are not exported to it. No `@sentry/node` dependency; exception capture and releases remain a Sentry SDK concern.
4. **Pushgateway metrics exporter, batch-size tuning, per-signal TLS files and attribute limits from ArchiPy's config are not ported.** `METRICS_EXPORTER` is `otlp` or `pull`. `StartObservabilityOptions` accepts custom processors and readers for anything else.
5. **`LOGS_EXPORTER` keeps ArchiPy's meaning.** `console` is stdout only (pino always writes there), `otlp` additionally emits OpenTelemetry log records from the same call, so redaction and level handling are shared and nothing is exported twice.
6. **No custom CLS id plumbing.** The request id is the `nestjs-cls` id (`ClsService.getId()`), set by a small middleware that also creates the context when none is active, so it works both with the module's own `ClsModule` and with the one `PostgresModule` registers (`registerCls: false`). A middleware is used instead of `ClsModule`'s `generateId` because the latter cannot be configured from outside when another module owns `ClsModule`.
7. **Health probes are not built on `@nestjs/terminus`.** The brief asked for an abstract `HealthIndicator` token and a controller factory, and the probes are about thirty lines. 503 responses use Nest's `ServiceUnavailableException` carrying the report, because `toErrorBody` in core strips `details` and rewrites the message of every status of 500 or above.
8. **No 503 domain error.** Core's taxonomy has no unavailable class, so probes throw Nest's `ServiceUnavailableException`. A core `UnavailableError` (`UNAVAILABLE`, 503) would let readiness failures flow through `DomainExceptionFilter`, but `toErrorBody` would still hide the report.
9. **Own errors.** `ObservabilityError` and `ObservabilityStartError` extend core's `InternalError` and keep the cause. SDK start failures are wrapped; exporter failures at runtime are not thrown, they go to the OpenTelemetry diagnostics channel.
10. **Gauge = synchronous `Gauge` instrument.** `GaugeMetric.set` uses `meter.createGauge`; `observableGauge` is available for callback style.
11. **Span status follows ArchiPy.** `BaseError` and `HttpException` below 500 are recorded (exception event, `error.type`) but leave the status unset.
12. **`oxlintrc.json` has one override.** `node/no-process-env` is off for `packages/observability/src/register.ts`, the only file that reads `process.env`; the lint and no-comments scripts also list the new package.
13. **ESM ordering.** `import '@archinest/observability/register'` as the first import works for CJS libraries (Nest, Express, pg, ioredis). Builtins and ESM-only libraries imported statically from the entry module are linked before `register` runs; use `node --import @archinest/observability/register` for those. Both paths are exercised by `test/otlp-wire.spec.ts`.

### Tests

- Unit tests use in-memory span, metric and log exporters through `@archinest/observability/testing`.
- `test/otlp-wire.spec.ts` runs a local OTLP receiver and child processes through the real `register` entry (needs `dist`).
- `test/collector.integration.spec.ts` ran against `otel/opentelemetry-collector-contrib` in Docker with a file exporter, over gRPC, `http/protobuf` and `http/json`, all three signals. `npm run test:integration -w @archinest/observability` starts and stops the container.
