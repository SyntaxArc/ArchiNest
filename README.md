# ArchiNest

ArchiPy's layer-first architecture, vocabulary and unit of work, carried into NestJS by extending the framework's own primitives instead of replacing them.

**Documentation:** <https://syntaxarc.github.io/ArchiNest/>

This repository is the library. It is an npm workspaces monorepo.

| Package | Role |
| --- | --- |
| `@archinest/core` | Config sections, entity bases, error taxonomy and localisation, exception filters, `AppUtils`, DTOs, helpers, the Vault settings source and the `@Transactional()` contract. No ORM or driver dependency. |
| `@archinest/postgres-prisma` | `PrismaService`, `PostgresAdapter`, `PostgresModule` and the `TransactionRunner` implementation, built on `@nestjs-cls/transactional`. |
| `@archinest/postgres-typeorm` | The TypeORM alternative to `@archinest/postgres-prisma`: `TypeOrmModule`, `TypeOrmAdapter`, `TypeOrmTransactionRunner`, entity bases, error mapping and migration helpers. |
| `@archinest/sqlite` | SQLite on the TypeORM adapter and `node:sqlite`. |
| `@archinest/mysql` | MySQL on the TypeORM adapter and `mysql2`. |
| `@archinest/starrocks` | StarRocks on the TypeORM adapter and the MySQL protocol. |
| `@archinest/redis` | `RedisAdapter` on ioredis, `RedisMock`, streams, search, client-side caching, cache decorators, distributed locks and rate limiting. |
| `@archinest/elasticsearch` | Elasticsearch adapter. |
| `@archinest/scylladb` | ScyllaDB and Cassandra adapter with CQL, table helpers and prepared statements. |
| `@archinest/kafka` | Kafka producer, consumer and admin adapters. |
| `@archinest/minio` | S3-compatible object storage, including presigned URLs and large uploads. |
| `@archinest/email` | SMTP with connection pooling, attachments and templates. |
| `@archinest/vault` | Vault KV v2 secrets, dynamic leases and the transit engine. |
| `@archinest/keycloak` | Keycloak adapter and admin API, mock, JWT verification, auth guards, `@Roles()` and `@CurrentUser()`. |
| `@archinest/grpc` | gRPC interceptors, error mapping, metrics, rate limiting, protobuf DTOs, TLS and streaming helpers; Keycloak guards in `@archinest/grpc/keycloak`. |
| `@archinest/temporal` | Temporal client, workers, schedules, and base classes for workflows and activities. |
| `@archinest/observability` | OpenTelemetry traces, metrics and logs, OTLP or Pushgateway export, a structured logger with trace correlation, `@TraceSpan()` and health endpoints. |
| `@archinest/parsian-ipg` | Parsian Shaparak payment gateway. |
| `@archinest/saman-ipg` | Saman Shaparak payment gateway, classic and Neo-PG. |
| `@archinest/lint-config` | oxlint preset carrying the architecture policies, plus fixtures that prove the rules still fire. |

Packages with more to explain than this table have their own `README.md`.

ArchiNest does not cover all of ArchiPy. `docs/archipy-parity-checklist.md` says what is in the code and what is still open, with the ArchiPy module and feature each item follows.

## Why ArchiNest

NestJS leaves open how a service is configured, where a transaction starts, what an error looks like to a client and which folder may import which. ArchiNest answers these questions once, the way ArchiPy does for Python.

- **One configuration for everything.** A typed class, validated at startup. `imports: [RedisModule, KafkaModule]` is enough: every module reads its own section.
- **One package for each integration.** Databases, caches, queues, Keycloak, Vault, Temporal, email and payment gateways, each behind a port. The core has no driver.
- **`@Transactional()` on the logic.** Nested calls join the open transaction, and Prisma and TypeORM work the same way.
- **Domain errors with stable codes.** The edge turns them into an HTTP or gRPC status and a message in English or Persian.
- **Tests without a server.** `RedisMock`, `KeycloakMock` and in-memory databases stand behind the same ports.
- **Layers the linter enforces.** An import that crosses them fails the build.
- **Still NestJS.** Modules, providers, guards, pipes and filters stay as they are.

ArchiNest costs more structure than idiomatic NestJS. It earns its place with several domains, more than one developer, or teams that move between ArchiPy and NestJS. It is the wrong choice for a small service with one domain, where the official Nest and Prisma recipe is simpler and correct. [Why ArchiNest](https://syntaxarc.github.io/ArchiNest/getting-started/why_archinest/) compares the two in detail.

## Requirements

Node 22 or newer. NestJS 12, TypeScript 6, Prisma 7.10.x. The exact versions are pinned in the `package.json` files.

## Quick tour

```ts
import { AlreadyExistsError, BaseConfig, ConfigModule, DeletableEntity, Transactional } from '@archinest/core';
import { PostgresAdapter, PostgresModule } from '@archinest/postgres-prisma';
import { RedisModule } from '@archinest/redis';
```

Configuration is one class with a section for each integration. `ConfigModule.forRoot` makes it global, and every module reads its own section from it. Environment variables use `SECTION__FIELD`.

```ts
class AppConfig extends BaseConfig {
  override APP_NAME = 'orders';
}

@Module({ imports: [ConfigModule.forRoot(AppConfig), RedisModule] })
class AppModule {}
```

```
ENVIRONMENT=PRODUCTION
HTTP__SERVE_PORT=8080
POSTGRES__HOST=db.internal
```

Errors carry a stable code and an HTTP status. An exception filter at the edge turns them into a stable body.

```ts
class UserAlreadyExistsError extends AlreadyExistsError {
  static override readonly code = 'USER_ALREADY_EXISTS';
  static override readonly messageEn = 'A user with this email already exists';
  static override readonly messageFa = 'کاربری با این ایمیل وجود دارد';
}
```

```ts
providers: [{ provide: APP_FILTER, useClass: DomainExceptionFilter }]
```

An error class holds its message in both languages, as in ArchiPy. The filter answers with `messageFa` when its `language` option is `LanguageType.Fa`, and with the English message otherwise. `AppUtils.createHttpApp` passes `LANGUAGE`, which is Persian by default.

`AppUtils.createHttpApp` builds the Nest application from the `HTTP` section: CORS, gzip, trusted hosts, HTTPS redirect, body and form limits, validation, and the catch-all `ApplicationExceptionFilter` answering in `LANGUAGE`. One difference from ArchiPy is deliberate: CORS credentials are off by default, and the configuration is rejected when they are combined with an origin list or expression that matches any origin.

```ts
const app = await AppUtils.createHttpApp(AppModule);
await AppUtils.listen(app);
```

With `VAULT__ENABLED=true`, `ConfigModule.forRoot` also reads secrets from Vault before the first module starts.

The unit of work lives on logics. Nested calls reuse the open transaction.

```ts
@Injectable()
export class UserLogic {
  constructor(private readonly users: UserRepository) {}

  @Transactional()
  async createUser(input: CreateUserInputDto): Promise<CreateUserOutputDto> {
    if (await this.users.existsByEmail(input.email)) {
      throw new UserAlreadyExistsError({ email: input.email });
    }
    return this.users.create(CreateUserCommandDto.from(input));
  }
}
```

Repositories reach the ambient client through `PostgresAdapter`.

```ts
@Injectable()
export class UserPostgresAdapter {
  constructor(private readonly postgres: PostgresAdapter<PrismaClient>) {}

  insert(email: string) {
    return this.postgres.client.user.create({ data: { email } });
  }
}
```

Wiring the module. The application owns the generated Prisma client and its driver adapter, so the library never imports a generated client.

```ts
PostgresModule.forRootAsync({
  inject: [AppConfig],
  useFactory: (config: AppConfig) => ({
    client: new PrismaClient({
      adapter: new PrismaPg({ connectionString: buildPostgresUrl(config.POSTGRES) }),
    }),
  }),
})
```

An application with several databases registers each further one with a `name`, and picks it in the unit of work with `@Transactional('reports')`.

`PostgresModule` is global and registers `ClsModule` with the transactional plugin, so `TransactionRunner` is injectable everywhere. Do not register a second `ClsModule.forRoot` with its own transactional plugin for the same connection.

## Architecture enforcement

```
npx archinest-lint-config
```

writes a `.oxlintrc.json` that extends the preset. oxlint does not inherit `settings` through `extends`, so the command copies the boundaries element definitions into your config. Alternatively point oxlint straight at the preset:

```
oxlint -c node_modules/@archinest/lint-config/oxlintrc.base.json src
```

The preset needs `oxlint`, `eslint-plugin-boundaries`, `eslint-plugin-import-x` and `eslint-import-resolver-typescript` installed, all pinned exactly.

## Development

```
npm install
npm run build
npm run lint
npm test
```

Integration tests start their own containers through testcontainers, so they need Docker. Run `npm run test:integration` (add a path such as `packages/redis/test` to run one package). Without Docker they are skipped locally and fail when `CI=true`. Set `ARCHINEST_TEST_DATABASE_URL` to use an existing Postgres instead of a container.

```
docker run -d --rm -p 54329:5432 -e POSTGRES_PASSWORD=pw -e POSTGRES_DB=archinest_test postgres:17-alpine
ARCHINEST_TEST_DATABASE_URL=postgresql://postgres:pw@localhost:54329/archinest_test npm run test:integration
```

The TypeORM suite and the compiled ESM migration check run in the same command.

`npm run verify` runs build, lint, typecheck and tests in order.

The Gherkin acceptance features in `features/` run with `npm run test:features` (one Cucumber process per feature, in parallel), `npm run test:features:seq` (one process) and `npm run test:coverage`. They start their own containers through testcontainers, so they need Docker. `npm run pull-test-images` pre-pulls the images. See `features/README.md`.

Source files carry no comments. Naming and structure carry the meaning, and `ARCHITECTURE.md` carries the rationale. `npm run lint` enforces this.

## Example application

`examples/starter` is a user service built on these packages, after ArchiPy's user example: PostgreSQL through TypeORM, a Redis cache, a unit of work, health probes and structured logs, with the architecture rules enforced by lint. The [Complete Example](https://syntaxarc.github.io/ArchiNest/getting-started/complete_user_example/) page explains it file by file. Build the library at the repository root first, then follow `examples/starter/README.md`.
