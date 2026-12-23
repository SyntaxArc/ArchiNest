# Features

This directory holds ArchiNest's acceptance tests. They are Gherkin features run by `@cucumber/cucumber` with step definitions in TypeScript. The layout and the vocabulary follow the `features/` directory of ArchiPy, which is the main test layer of that project. In ArchiNest they are an additional layer: the Vitest specs next to the sources and under `packages/*/test` stay as they are.

## Layout

```
features/
  <area>.feature              one feature per area, named like the ArchiPy feature it mirrors
  environment.ts              Before, After, BeforeAll and AfterAll (ArchiPy environment.py)
  scenario_context.ts         ScenarioContext, the per-scenario state and cleanup (ArchiPy scenario_context.py)
  test_containers.ts          on-demand containers (ArchiPy test_containers.py)
  test_entity.ts              the Postgres test entities and row types (ArchiPy test_entity.py)
  test_entity_factory.ts      Prisma and TypeORM clients, harnesses and drivers (ArchiPy test_entity_factory.py)
  test_helpers.ts             shared helpers, error classes and config fixtures (ArchiPy test_helpers.py)
  test_helpers_otel.ts        in-memory telemetry, OpenTelemetry sessions and the Nest test apps (ArchiPy test_helpers_otel.py)
  shared_telemetry_stack.ts   the OpenTelemetry collector readers shared by the scenarios (ArchiPy shared_telemetry_stack.py)
  test_servers.ts             the Nest test apps and the fake Keycloak server (ArchiPy test_servers.py)
  test_grpc.ts                the gRPC test server and clients (ArchiPy grpc_test_utils.py)
  test_http_apps.ts           the Nest HTTP apps and requests of the app utility features
  test_payment_gateway.ts     the fake payment gateway of the Parsian and Saman features
  test_apm.ts                 queries against Elastic APM Server and Elasticsearch
  proto/                      the service definition of the gRPC features
  fixtures/                   child-process probes for the span scenarios
  otel_apps/                  child-process apps for the propagation scenarios (like ArchiPy test_workflows/)
  steps/
    <area>_steps.ts           the steps of one area, with ArchiPy's step file names (ArchiPy steps/<area>_steps.py)
    common_steps.ts           steps shared by every feature
```

Every feature file and step file has the name of its ArchiPy counterpart. Scenarios that ArchiPy also has keep its title and step wording; ArchiNest is asynchronous only, so ArchiPy's sync and async twins become one scenario. ArchiNest-only scenarios follow the mirrored ones in the feature of the same area. Where a scenario runs against several implementations, a Scenario Outline column picks it, as in ArchiPy's `redis_adapter.feature`: `adapter_type` is `mock`, `container` or `cluster` for Redis, `mock` or `container` for Keycloak, and `prisma` or `typeorm` for Postgres. ArchiPy's `scenario_context_pool_manager.py` has no counterpart, because a Cucumber World is already per scenario.

Each feature opens with a description that names the ArchiPy feature it mirrors and lists the places where ArchiNest behaves differently. Gherkin comments are not used anywhere, and `scripts/check-no-comments.mjs` rejects them.

Step expressions are global, and Cucumber treats Given, When and Then as the same keyword. Two steps with the same text in different files are an ambiguity error, so the text of a step is specific to its area. Steps that report a failure store it under the key `error`, which lets the common steps assert on its class, code and status.

## Running

Build first, because the features load the packages from `dist`:

```
npm run build
npm run test:features
```

`npm run test:features` is a port of ArchiPy's `behave_parallel.py` (`scripts/features-parallel.mjs`). It starts one Cucumber process per feature file, so each feature starts the containers its tags ask for in its own process and features never share state. Arguments before `--` belong to the runner, and arguments after `--` go to every Cucumber process:

```
npm run test:features -- features/redis_adapter.feature features/cache_decorator.feature --jobs 2
npm run test:features -- --exclude features/otel.feature --exclude features/keycloak_adapter.feature
npm run test:features -- features/jwt_utils.feature:9
npm run test:features -- --jobs 4 --heavy-jobs 2 -- --tags "@needs-redis"
npm run test:features -- features/password_utils.feature -- --name "Hash a password"
npm run test:features:seq
```

| Option | Meaning |
| --- | --- |
| `FEATURE ...` | feature files to run, default every `features/*.feature`; a `:line` suffix selects a scenario |
| `-j`, `--jobs N` | features to run at the same time, default `FEATURE_JOBS` or the CPU count capped at 8 |
| `--heavy-jobs N` | of those, features tagged `@needs-keycloak`, `@needs-redis-cluster`, `@needs-apm-server` or `@needs-starrocks` to run at the same time, default `FEATURE_HEAVY_JOBS` or 3 |
| `--exclude FEATURE` | feature file to leave out, repeatable; the core group of the CI workflow is defined this way |
| `--timeout SECONDS` | stop a feature that runs longer |
| `--coverage` | collect V8 coverage and write the c8 report at the end |
| `--sequential` | run all the selected features in one Cucumber process, like `behave` without the runner (`npm run test:features:seq`) |

Scheduling starts the longest feature first, using the durations of the previous run in `.feature-durations.json`, and a feature with no recorded duration is assumed to take 30 seconds. The tags of the feature file decide which features are heavy, because Keycloak, a six-node Redis cluster, APM Server with Elasticsearch and StarRocks need much more than the others. The output is one line per finished feature, the last 40 lines of the log of a failed feature, a summary table, and a non-zero exit status when any feature failed. The full output of every feature is in `.feature-logs/<feature>.log`. Both `.feature-logs/` and `.feature-durations.json` are ignored by git. In GitHub Actions the table is also written to the job summary.

The steps load through `tsx` with `tsconfig.test.json`, so decorators use the legacy form the packages are compiled with. esbuild emits no decorator metadata, so classes declared inside steps give every Nest injection an explicit `@Inject` token and every TypeORM column an explicit type.

`npm run pull-test-images` pulls every image listed in `.env.test`, including the Ryuk image, four at a time, so a run does not wait for downloads.

The Prisma features need the generated test client. The runner calls `prisma generate` for the fixture schema in `packages/postgres-prisma/test/fixtures` when `generated/client.ts` is missing or older than `schema.prisma`. Nothing else has to run first, and no database is needed for the generation.

## Coverage

`npm run test:coverage` runs the Vitest suite and then the parallel runner with `--coverage`. Every feature process writes V8 coverage through `NODE_V8_COVERAGE` into `coverage/tmp`, and the runner calls `c8 report` once with `.c8rc.json` after the last feature, the way ArchiPy combines its per-process data files. The report is `coverage/lcov.info` with a text summary on the console. `.c8rc.json` sets the source to `packages`, includes `packages/*/src`, and excludes specs, test fixtures, generated code and modules that contain only types. Coverage is measured over the features run. The Vitest run is not credited, because V8 coverage cannot see the sources that Vitest transforms. ArchiPy sets no minimum, so none is set here. `npm run test:features -- --coverage features/jwt_utils.feature` measures a single feature.

## Tags and containers

| Tag | Container | Image key in `.env.test` | Image |
| --- | --- | --- | --- |
| `@needs-postgres` | Postgres | `POSTGRES__IMAGE` | `postgres:17-alpine` |
| `@needs-mysql` | MySQL | `MYSQL__IMAGE` | `mysql:8.4.13.1` |
| `@needs-starrocks` | StarRocks | `STARROCKS__IMAGE` | `starrocks/allin1-ubuntu:4.2.1` |
| `@needs-redis` | Redis | `REDIS__IMAGE` | `redis:8.12.2-alpine` |
| `@needs-redis-cluster` | Redis cluster, three primaries and three replicas in one container on host networking | `REDIS_CLUSTER__IMAGE` | `redis:8.12.2-alpine` |
| `@needs-keycloak` | Keycloak with the `archinest` realm imported from `packages/keycloak/test/fixtures/realm.json` | `KEYCLOAK__IMAGE` | `quay.io/keycloak/keycloak:26.8.2` |
| `@needs-envoy` | Envoy in front of the test apps and Keycloak, configured by `packages/keycloak/test/fixtures/envoy.yaml` | `ENVOY__IMAGE` | `envoyproxy/envoy:v1.40.2` |
| `@needs-otel-collector` | OpenTelemetry collector with the file exporter of `packages/observability/test/collector/collector.yaml` | `OTEL_COLLECTOR__IMAGE` | `otel/opentelemetry-collector-contrib:0.165.0` |
| `@needs-pushgateway` | Prometheus Pushgateway | `PUSHGATEWAY__IMAGE` | `prom/pushgateway:v1.11.5` |
| `@needs-apm-server` | Elastic APM Server | `APM_SERVER__IMAGE` | `elastic/apm-server:9.6.0` |
| `@needs-apm-collector` | OpenTelemetry collector in front of APM Server | `OTEL_COLLECTOR__IMAGE` | `otel/opentelemetry-collector-contrib:0.165.0` |
| `@needs-elasticsearch` | Elasticsearch | `ELASTIC__IMAGE` | `elastic/elasticsearch:9.6.0` |
| `@needs-kafka` | Kafka | `KAFKA__IMAGE` | `apache/kafka:4.4.0` |
| `@needs-minio` | MinIO | `MINIO__IMAGE` | `pgsty/minio:RELEASE.2026-08-04T00-00-00Z` |
| `@needs-mailpit`, `@needs-mailpit-plain` | Mailpit SMTP server, two configurations | `MAILPIT__IMAGE` | `axllent/mailpit:v1.35.1` |
| `@needs-vault` | Vault | `VAULT__IMAGE` | `hashicorp/vault:2.2.2` |

A tag on the Feature line or on a scenario starts the container before the first scenario that needs it. `ContainerManager` in `test_containers.ts` maps tags to containers, starts each one at most once per worker process, retries a failed start up to three times, and stops everything in `AfterAll`. The `testcontainers` package also removes leftovers on exit through its Ryuk container. Steps reach a running container with `ContainerManager.get('postgres')` and the other names.

Every worker process owns its containers, so a scenario never shares state with a scenario in another worker, and scenarios in one worker run one after another. Scenarios must still be self-contained: they create their data with unique names, and they clean up through `onCleanup` on the world. Postgres scenarios use the databases `archinest_prisma` and `archinest_typeorm` inside the worker's container. `preparePrismaDatabase()` creates the Prisma schema in the first from the fixture schema. The TypeORM features let TypeORM synchronize its test entities.

Because each worker starts its own Keycloak when it receives a Keycloak scenario, a run of the Keycloak group is faster with fewer workers on a small machine.

The images are pinned in `.env.test` at the project root, as in ArchiPy, together with the Ryuk image. `scripts/test-images.ts` reads the file, and a variable of the same name in the environment wins over it.

## Groups

The `tests` workflow runs the features in groups, one job each, as ArchiPy's workflow does:

| Group | Features |
| --- | --- |
| `keycloak_adapter` | `keycloak_adapter` |
| `keycloak_tokens_groups` | `keycloak_adapter_tokens_orgs`, `keycloak_adapter_management` |
| `keycloak_clients_tokens` | `keycloak_adapter_clients_tokens` |
| `keycloak_auth_guards` | `keycloak_auth_guards` |
| `keycloak_mappers_envoy` | `keycloak_adapter_authn_mappers`, `keycloak_auth_guards_cache_envoy` |
| `keycloak_auth_guards_grpc` | `keycloak_auth_guards_grpc`, `grpc_rate_limit` |
| `postgres` | `atomic_transactions_postgres` |
| `sql_mysql_sqlite` | `atomic_transactions_mysql`, `atomic_transactions_sqlite`, `sqlalchemy_multiple_databases` |
| `sql_starrocks` | `atomic_transactions_starrocks` |
| `telemetry` | `otel`, `otel_configuration` |
| `redis` | `redis_adapter`, `cache_decorator` |
| `elasticsearch` | `elastic_adapter` |
| `kafka_a` | `kafka_adapters` |
| `kafka_b` | `kafka_clients_spans` |
| `minio` | `minio_adapter`, `fastapi_minio_upload` |
| `email` | `email_adapter` |
| `vault` | `vault_adapter` |
| `apm_workflows` | `keycloak_adapter_apm` |
| `apm_sql` | `atomic_transactions_apm_postgres`, `atomic_transactions_apm_mysql` |
| `apm_sql_starrocks` | `atomic_transactions_apm_starrocks` |
| `apm_services` | `vault_adapter_apm`, `minio_adapter_apm`, `email_adapter_apm`, `elastic_adapter_apm` |
| `apm_messaging` | `elastic_apm_telemetry`, `redis_adapter_apm` |
| `core` | every other feature |

The core group is defined by exclusion, so a new feature file runs there without a change to the workflow. Its features need no Docker, except `base_config`, which has Vault scenarios. Run a group locally by listing its files. The features that need no Docker at all are the ones without a `@needs-` tag:

```
npm run test:features -- features/redis_adapter.feature features/cache_decorator.feature
npm run test:features -- $(grep -lE '@needs-' features/*.feature | sed 's/^/--exclude /')
```

The workflow lists the groups slowest first, runs each on Node 22 and 24, and uses 4 jobs with 2 heavy jobs. A group is skipped when the pull request touches neither its package, its feature files, nor a shared file. The logs of a failed group are uploaded as the `feature-logs-<node>-<group>` artifact.
