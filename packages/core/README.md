# @archinest/core

The base of every ArchiNest package: typed configuration, domain errors with HTTP and gRPC statuses, DTOs and entities,
the `@Transactional()` unit of work and a set of utilities. It has no ORM or database driver.

[Documentation](https://syntaxarc.github.io/ArchiNest/tutorials/) · [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/) · [Changelog](https://syntaxarc.github.io/ArchiNest/community/changelog/) · [Issues](https://github.com/SyntaxArc/ArchiNest/issues)

Part of [ArchiNest](https://github.com/SyntaxArc/ArchiNest), a NestJS port of [ArchiPy](https://github.com/SyntaxArc/ArchiPy). Needs Node 22 or later and NestJS 12. The package is an ES module.

New to ArchiNest? The [Quickstart](https://syntaxarc.github.io/ArchiNest/getting-started/quickstart/) builds a small HTTP service on SQLite.

## Installation

```bash
npm install @archinest/core @nestjs/common @nestjs/core @nestjs/platform-express class-validator class-transformer reflect-metadata rxjs
```

TypeScript needs `experimentalDecorators` and `emitDecoratorMetadata`. Compile with `tsc` or SWC. Tools based on esbuild,
such as `tsx`, do not emit decorator metadata, so constructor injection fails under them.

## Configuration

A service has one configuration: a class that extends `BaseConfig`. It has a section for each integration, and you add
sections of your own as fields. Import `ConfigModule.forRoot(AppConfig)` once in the root module. It reads the environment and
`.env`, validates the result and makes it global. Every ArchiNest module then reads its own section, so
`imports: [RedisModule]` is enough. A wrong value stops the start with one `ConfigError` that lists every problem.

```ts
import { Module } from '@nestjs/common';
import { BaseConfig, ConfigModule } from '@archinest/core';

class CatalogConfigSection {
  PAGE_SIZE = 20;

  validate(): string[] {
    return this.PAGE_SIZE >= 1 && this.PAGE_SIZE <= 100 ? [] : ['CATALOG__PAGE_SIZE must be between 1 and 100'];
  }
}

class AppConfig extends BaseConfig {
  override APP_NAME = 'catalog';
  CATALOG = new CatalogConfigSection();
}

@Module({ imports: [ConfigModule.forRoot(AppConfig)] })
class AppModule {}

const config = AppConfig.load({ env: { HTTP__SERVE_PORT: '9000', CATALOG__PAGE_SIZE: '50' } });
console.log(config.HTTP.SERVE_PORT, config.CATALOG.PAGE_SIZE, config.REDIS.PORT);
```

Output:

```text
9000 50 6379
```

In a provider, inject `AppConfig`. Outside Nest, call `BaseConfig.setGlobal(new AppConfig())` and `BaseConfig.globalConfig()`.
`load` with an `env` reads nothing from the machine, which suits tests. A variable is named `SECTION__FIELD`, and nested
sections add one more part, as in `GRPC__TLS__CERT_FILE`. See [Configuration](https://syntaxarc.github.io/ArchiNest/tutorials/config_management/) for `.env` files,
environments and secrets from Vault, and the [reference](https://syntaxarc.github.io/ArchiNest/api_reference/configs/) for every field.

## Errors

Logic throws a domain error and knows nothing about the transport. Each class carries its HTTP status, gRPC status and a
stable code. Extend the class that fits to define your own.

```ts
import { NotFoundError } from '@archinest/core';

class OrderNotFoundError extends NotFoundError {
  static override readonly code = 'ORDER_NOT_FOUND';
  static override readonly messageEn = 'Order not found';
  static override readonly messageFa = 'سفارش پیدا نشد';
}

const error = new OrderNotFoundError({ orderId: '42' });
console.log(error.code, error.httpStatus, error.grpcStatus, error.details);
```

Output:

```text
ORDER_NOT_FOUND 404 5 { orderId: '42' }
```

| Group | Examples | HTTP |
| --- | --- | --- |
| Authentication | `UnauthenticatedError`, `TokenExpiredError`, `InvalidCredentialsError` | 401 |
| Permission | `PermissionDeniedError`, `AccountLockedError` | 403 |
| Validation | `InvalidArgumentError`, `OutOfRangeError`, `InvalidNationalCodeError` | 400 |
| Resources | `NotFoundError`, `AlreadyExistsError`, `ConflictError`, `ResourceExhaustedError` | 404, 409, 429 |
| Business rules | `BusinessRuleViolationError`, `InvalidStateError`, `InsufficientBalanceError` | 402, 409 |
| Network | `RateLimitExceededError`, `ServiceUnavailableError`, `GatewayTimeoutError` | 429, 503, 504 |
| Database and cache | `DatabaseQueryError`, `DatabaseDeadlockError`, `CacheUnavailableError` | 409, 500, 503 |
| System | `InternalError`, `ConfigurationError`, `DeadlineExceededError` | 408, 500, 503 |

Every error has a message in Persian and in English, and your own classes declare both. Persian is the default; set
`LANGUAGE` to change it.

## HTTP application and DTOs

`AppUtils.createHttpApp` creates a Nest application from the `HTTP` section. It validates request bodies and turns errors
into responses, so a controller needs no `try` block. DTOs extend `BaseDto` and use `class-validator`.

```ts
import 'reflect-metadata';
import { Body, Controller, Get, Module, Param, Post } from '@nestjs/common';
import { IsInt, IsPositive } from 'class-validator';
import { AppUtils, BaseConfig, BaseDto, LanguageType, NotFoundError } from '@archinest/core';

class CreateOrderDto extends BaseDto {
  @IsInt()
  @IsPositive()
  amount!: number;
}

@Controller('orders')
class OrderController {
  @Post()
  create(@Body() input: CreateOrderDto): CreateOrderDto {
    return input;
  }

  @Get(':id')
  find(@Param('id') id: string): never {
    throw new NotFoundError({ orderId: id });
  }
}

@Module({ controllers: [OrderController] })
class OrderModule {}

class OrderConfig extends BaseConfig {
  override LANGUAGE = LanguageType.En;
}

const settings = OrderConfig.load();

const app = await AppUtils.createHttpApp(OrderModule, settings, { nest: { logger: false } });
await app.listen(0, '127.0.0.1');

const response = await fetch(`${await app.getUrl()}/orders/42`);
console.log(response.status, await response.text());
await app.close();
```

Output:

```text
404 {"statusCode":404,"code":"NOT_FOUND","message":"Requested resource not found","details":{"orderId":"42"}}
```

Errors of 500 and above are answered with a general message and without details. In an application that you create
yourself, register `ApplicationExceptionFilter`, or `DomainExceptionFilter` to handle domain errors only. See
[Error Handling](https://syntaxarc.github.io/ArchiNest/tutorials/error_handling/).

## Unit of work

`@Transactional()` runs a method in one transaction. It commits when the method returns and rolls back when it throws. A nested
call joins the open transaction. The runner comes from the database package that you install, so the logic does not
depend on an ORM.

```ts
import { Injectable } from '@nestjs/common';
import { Transactional } from '@archinest/core';

abstract class AccountRepository {
  abstract add(accountId: string, amount: number): Promise<void>;
}

@Injectable()
export class TransferLogic {
  constructor(private readonly accounts: AccountRepository) {}

  @Transactional()
  async transfer(from: string, to: string, amount: number): Promise<void> {
    await this.accounts.add(from, -amount);
    await this.accounts.add(to, amount);
  }
}
```

`@Transactional({ propagation: 'requires-new' })` opens a transaction of its own, and `@Transactional({ savepoint: true })`
rolls back only itself when it fails. `@PostgresTransactional`, `@MySQLTransactional`, `@SQLiteTransactional` and
`@StarRocksTransactional` name the database. The database packages also share the search
types `SearchQuery`, `FilterOperationType` and `SortOrderType`, and the entity bases `BaseEntity`, `UpdatableEntity` and
`DeletableEntity`.

## Decorators and utilities

| Decorator | Purpose |
| --- | --- |
| `@Retry` | Calls an async method again when it fails, with delay, backoff and jitter |
| `@Timeout(seconds)` | Rejects with `DeadlineExceededError` when a method takes longer |
| `@TtlCache` | Keeps results in the memory of the process |
| `@Timing()` | Logs how long a method took |
| `@Singleton()` | Returns one instance for every `new` |
| `@Public()` | Marks a route that guards let through without a token, as the health routes are |
| `@MethodDeprecationWarning`, `@ClassDeprecationWarning` | Warn about old code. The `...Error` variants throw |

`retry`, `timeout`, `timing` and `ttlCache` do the same for a plain function.

| Class | Purpose |
| --- | --- |
| `JwtUtils`, `PasswordUtils`, `TotpUtils` | Access and refresh tokens, password hashing and policy, one-time codes |
| `DatetimeUtils` | Dates, the Jalali calendar and Iranian holidays |
| `StringUtils` | Persian text, digits, masking and naming styles |
| `BaseUtils` | Iranian phone numbers and national codes |
| `FileUtils` | Signed links with an expiry time, file extension checks |

```ts
import { BaseUtils, DatetimeUtils } from '@archinest/core';

console.log(BaseUtils.sanitizeIranianLandlineOrPhoneNumber('+98 912 345 6789'));
console.log(DatetimeUtils.convertToJalali(new Date('2026-03-20T06:00:00Z')));
```

Output:

```text
09123456789
{ year: 1404, month: 12, day: 29 }
```

See [Decorators](https://syntaxarc.github.io/ArchiNest/tutorials/helpers/decorators/) and [Utilities](https://syntaxarc.github.io/ArchiNest/tutorials/helpers/utils/) for the options and more examples.

## ArchiNest packages

Install only what the service uses, and keep all packages on the same version.

| Package | Purpose |
| --- | --- |
| [`@archinest/postgres-prisma`](https://www.npmjs.com/package/@archinest/postgres-prisma) | PostgreSQL with Prisma |
| [`@archinest/postgres-typeorm`](https://www.npmjs.com/package/@archinest/postgres-typeorm) | PostgreSQL with TypeORM |
| [`@archinest/mysql`](https://www.npmjs.com/package/@archinest/mysql) | MySQL |
| [`@archinest/sqlite`](https://www.npmjs.com/package/@archinest/sqlite) | SQLite |
| [`@archinest/starrocks`](https://www.npmjs.com/package/@archinest/starrocks) | StarRocks |
| [`@archinest/redis`](https://www.npmjs.com/package/@archinest/redis) | Redis, caching, locks and rate limiting |
| [`@archinest/scylladb`](https://www.npmjs.com/package/@archinest/scylladb) | ScyllaDB and Cassandra |
| [`@archinest/elasticsearch`](https://www.npmjs.com/package/@archinest/elasticsearch) | Elasticsearch |
| [`@archinest/kafka`](https://www.npmjs.com/package/@archinest/kafka) | Kafka |
| [`@archinest/minio`](https://www.npmjs.com/package/@archinest/minio) | S3-compatible object storage |
| [`@archinest/keycloak`](https://www.npmjs.com/package/@archinest/keycloak) | Keycloak and authentication guards |
| [`@archinest/vault`](https://www.npmjs.com/package/@archinest/vault) | HashiCorp Vault |
| [`@archinest/email`](https://www.npmjs.com/package/@archinest/email) | SMTP email |
| [`@archinest/temporal`](https://www.npmjs.com/package/@archinest/temporal) | Temporal workflows |
| [`@archinest/grpc`](https://www.npmjs.com/package/@archinest/grpc) | gRPC microservices |
| [`@archinest/observability`](https://www.npmjs.com/package/@archinest/observability) | Traces, metrics, logs and health checks |
| [`@archinest/parsian-ipg`](https://www.npmjs.com/package/@archinest/parsian-ipg) | Parsian payment gateway |
| [`@archinest/saman-ipg`](https://www.npmjs.com/package/@archinest/saman-ipg) | Saman payment gateway |
| [`@archinest/lint-config`](https://www.npmjs.com/package/@archinest/lint-config) | Architecture lint rules |

## License

[MIT](https://github.com/SyntaxArc/ArchiNest/blob/master/LICENSE)
