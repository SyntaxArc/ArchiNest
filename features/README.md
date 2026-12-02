# Features

This directory holds ArchiNest's acceptance tests. They are Gherkin features run by `@cucumber/cucumber` with step definitions in TypeScript. The layout and the vocabulary follow the `features/` directory of ArchiPy, which is the main test layer of that project. In ArchiNest they are an additional layer: the Vitest specs next to the sources and under `packages/*/test` stay as they are.

## Layout

```
features/
  <area>.feature            one feature per area, ArchiPy file names where the area exists in ArchiPy
  environment.ts            Before, After, BeforeAll and AfterAll (ArchiPy environment.py)
  scenario_context.ts       ScenarioContext, the per-scenario state and cleanup (ArchiPy scenario_context.py)
  test_containers.ts        on-demand containers (ArchiPy test_containers.py)
  test_helpers.ts           small shared helpers (ArchiPy test_helpers.py)
  <area>_*.ts               fixtures and helpers of one area (ArchiPy test_entity.py, test_servers.py, ...)
  steps/
    <area>_steps.ts         the steps of one feature (ArchiPy steps/<area>_steps.py)
    <area>_<part>_steps.ts  overflow of a large feature, so no file passes about 300 lines
    common_steps.ts         steps shared by every feature
```

Each feature opens with a description that names the ArchiPy feature it mirrors and lists the places where ArchiNest behaves differently. Gherkin comments are not used anywhere, and `scripts/check-no-comments.mjs` rejects them.

Step expressions are global, and Cucumber treats Given, When and Then as the same keyword. Two steps with the same text in different files are an ambiguity error, so the text of a step is specific to its area. Steps that report a failure store it under the key `error`, which lets the common steps assert on its class, code and status.

## Running

Build first, because the features load the packages from `dist`:

```
npm run build
npm run test:features
```

`npm run test:features` runs every feature in parallel worker processes. Arguments pass through to Cucumber, so a subset is selected by listing files:

```
npm run test:features -- features/redis_adapter.feature features/redis_cache_lock_rate_limit.feature
npm run test:features -- features/jwt_utils.feature:9
npm run test:features -- --tags "@needs-keycloak"
npm run test:features -- --name "Hash a password"
```

The number of workers is three, or the number of CPUs when that is lower. Set `FEATURES_WORKERS` to change it, and `FEATURES_WORKERS=1` runs everything in one process. Passing `--parallel` explicitly wins over both. The runner lives in `scripts/run-features.mjs`. It loads the steps through `tsx` with `tsconfig.test.json`, so decorators use the legacy form the packages are compiled with. esbuild emits no decorator metadata, so classes declared inside steps give every Nest injection an explicit `@Inject` token and every TypeORM column an explicit type.

The Prisma features need the generated test client. The runner calls `prisma generate` for the fixture schema in `packages/postgres-prisma/test/fixtures` when `generated/client.ts` is missing or older than `schema.prisma`. Nothing else has to run first, and no database is needed for the generation.

## Coverage

`npm run test:coverage` runs the Vitest suite and then the features under `c8`. The report is written to `coverage/lcov.info` with a text summary on the console. `.c8rc.json` sets the source to `packages`, includes `packages/*/src`, and excludes specs, test fixtures, generated code and modules that contain only types. Coverage is measured over the features run. The Vitest run is not credited, because V8 coverage cannot see the sources that Vitest transforms. ArchiPy sets no minimum, so none is set here.

## Tags and containers

| Tag | Container | Image |
| --- | --- | --- |
| `@needs-postgres` | Postgres 17 | `postgres:17-alpine` |
| `@needs-redis` | Redis 7.4 | `redis:7.4-alpine` |
| `@needs-keycloak` | Keycloak 26.8 with the `archinest` realm imported from `packages/keycloak/test/fixtures/realm.json` | `quay.io/keycloak/keycloak:26.8.2` |
| `@needs-otel-collector` | OpenTelemetry collector with the file exporter of `packages/observability/test/collector/collector.yaml` | `otel/opentelemetry-collector-contrib:0.165.0` |

A tag on the Feature line or on a scenario starts the container before the first scenario that needs it. `ContainerManager` in `test_containers.ts` maps tags to containers, starts each one at most once per worker process, retries a failed start up to three times, and stops everything in `AfterAll`. The `testcontainers` package also removes leftovers on exit through its Ryuk container. Steps reach a running container with `ContainerManager.get('postgres')` and the other names.

Every worker process owns its containers, so a scenario never shares state with a scenario in another worker, and scenarios in one worker run one after another. Scenarios must still be self-contained: they create their data with unique names, and they clean up through `onCleanup` on the world. Postgres scenarios use the databases `archinest_prisma` and `archinest_typeorm` inside the worker's container. `preparePrismaDatabase()` creates the Prisma schema in the first from the fixture schema. The TypeORM features let TypeORM synchronize its test entities.

Because each worker starts its own Keycloak when it receives a Keycloak scenario, a run of the Keycloak group is faster with fewer workers on a small machine.

The images are pinned in `.env.test` at the project root, as in ArchiPy (`POSTGRES__IMAGE`, `REDIS__IMAGE`, `KEYCLOAK__IMAGE`, `OTEL_COLLECTOR__IMAGE` and the Ryuk image). `scripts/test-images.ts` reads the file, and a variable of the same name in the environment wins over it.

## Groups

Features without a tag need no Docker. The tagged ones fall into four groups that can run on their own:

- Postgres: `atomic_transactions_postgres_prisma`, `atomic_transactions_postgres_typeorm`, `sql_search_postgres`
- Redis: `redis_adapter`, `redis_cache_lock_rate_limit`
- Keycloak: `keycloak_adapter`, `keycloak_adapter_management`, `keycloak_adapter_tokens_orgs`, `keycloak_adapter_clients_tokens`, `keycloak_auth_guards`, `keycloak_auth_guards_cache_envoy`
- OTel: `otel`

Every other feature is in the core group. Run it with `npm run test:features -- --tags "not @needs-postgres and not @needs-redis and not @needs-keycloak and not @needs-otel-collector"`.
