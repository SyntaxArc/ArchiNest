---
title: Coming from ArchiPy
description: How the names and habits of ArchiPy map to ArchiNest, and what behaves differently.
---

# Coming from ArchiPy

ArchiNest keeps ArchiPy's layers, configuration, decorators and error codes. This page lists what changes when you move from
a Python service to a NestJS one.

## Names

| ArchiPy | ArchiNest |
| --- | --- |
| `services/` | `controllers/` |
| `configs/containers.py` | `configs/containers/`, one Nest module for each domain |
| `BaseConfig.set_global(AppConfig())` | `ConfigModule.forRoot(AppConfig)`, or `BaseConfig.setGlobal(new AppConfig())` outside Nest |
| `BaseConfig.global_config()` | `BaseConfig.globalConfig()`, or inject `AppConfig` |
| `AppUtils.create_fastapi_app` | `AppUtils.createHttpApp` |
| `AppUtils.create_async_grpc_app` | `createGrpcApp` from `@archinest/grpc` |
| `SingletonMeta` | A Nest provider, or the `@Singleton()` decorator outside the container |
| `ports.py`, `adapters.py`, `mocks.py` | `RedisPort`, `RedisAdapter`, `RedisMock` |
| `BaseDTO`, `PaginationDTO` | `BaseDto`, `PaginationDto` |
| `archipy[redis]` | `@archinest/redis` |
| behave and testcontainers | Cucumber and testcontainers, with the same feature files |

## Decorators

| ArchiPy | ArchiNest |
| --- | --- |
| `@postgres_sqlalchemy_atomic` | `@PostgresTransactional()` |
| `@mysql_sqlalchemy_atomic` | `@MySQLTransactional()` |
| `@sqlite_sqlalchemy_atomic` | `@SQLiteTransactional()` |
| `@starrocks_sqlalchemy_atomic` | `@StarRocksTransactional()` |
| `@sqlalchemy_atomic(registry=...)` | `@Transactional()`, or `@Transactional('reports')` for a database with a name |
| `@ttl_cache`, `@retry`, `@timeout`, `@timing` | `@TtlCache()`, `@Retry()`, `@Timeout()`, `@Timing()` |
| `@method_deprecation_error`, `@class_deprecation_error` | `@MethodDeprecationError()`, `@ClassDeprecationError()` |
| `@method_deprecation_warning`, `@class_deprecation_warning` | `@MethodDeprecationWarning()`, `@ClassDeprecationWarning()` |
| `@singleton` | `@Singleton()` |
| `@grpc_rate_limit` | `@GrpcRateLimit()` |
| `@trace_span`, `@trace_root`, `@trace_class` | `@TraceSpan()`, `@TraceRoot()`, `@TraceClass()` |
| `@measure_duration`, `@count_calls` | `@MeasureDuration()`, `@CountCalls()` |
| `@activity.defn`, `@workflow.defn` of the Temporal SDK | `@Activity()`, `@Workflow()` |
| `AtomicActivity` | `TransactionalActivity` |

A Python decorator works on a function too. A TypeScript decorator works on classes and methods only, so ArchiNest has
functions for the rest: `retry(fn)`, `timeout(fn, seconds)`, `timing(fn)`, `ttlCache(fn)`, `traceSpan(fn)`.

## Configuration sections

The structure and the variable names are ArchiPy's. `REDIS__MASTER_HOST` or `AUTH__JWT__ISSUER` means the same in both. A
section is renamed only where its name is a Python library:

| ArchiPy | ArchiNest |
| --- | --- |
| `POSTGRES_SQLALCHEMY`, `MYSQL_SQLALCHEMY` | `POSTGRES`, `MYSQL` |
| `SQLITE_SQLALCHEMY`, `STARROCKS_SQLALCHEMY` | `SQLITE`, `STARROCKS` |
| `FASTAPI`, `UVICORN` | `HTTP` |

See [Configuration Management](../tutorials/config_management.md).

## One asynchronous API

ArchiPy ships synchronous and asynchronous twins. In Node every call to the outside is asynchronous, so there is one
class for each adapter and every method returns a promise.

## Resources instead of flat methods

A large ArchiPy adapter is one class with many methods. In ArchiNest it has one property for each area:

```ts
import { RedisMock } from '@archinest/redis';

const redis = new RedisMock();
await redis.strings.set('greeting', 'hello', { ex: 60 });
await redis.hashes.hset('user:1', { name: 'Ada' });
console.log(await redis.strings.get('greeting'), await redis.hashes.hget('user:1', 'name'));
```

```text title="Output"
hello Ada
```

Each area has its own port, for example `StringsPort`, so a class can ask for only the part it uses.

## Dependency injection

There is no container object. An adapter's module registers the adapter from the global configuration, and Nest creates and
closes it. A class receives what it needs through its constructor. See
[Dependency Injection](../tutorials/dependency_injection.md).

## What behaves differently

- **CORS:** credentials are off by default. The configuration is rejected when they are combined with an origin that
  matches any site.
- **Validation:** `class-validator` decorators replace Pydantic. A DTO built with `BaseDto.validate` raises
  `InvalidArgumentError` with the failing fields.
- **ORM:** you choose Prisma or TypeORM for PostgreSQL. MySQL, SQLite and StarRocks use TypeORM.
- **Not ported:** the Pydantic AI integration has no counterpart.

The [parity checklist](../archipy-parity-checklist.md) lists every ArchiPy feature and its state in ArchiNest.

## See also

- [Concepts](concepts.md)
- [Configuration](../tutorials/config_management.md)
- [ArchiPy documentation](https://syntaxarc.github.io/ArchiPy/)
