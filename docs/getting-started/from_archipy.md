---
title: Coming from ArchiPy
description: How the names and habits of ArchiPy map to ArchiNest, and what behaves differently.
---

# Coming from ArchiPy

ArchiNest keeps ArchiPy's layers, environment variable names and error codes. This page lists what changes when you move
from a Python service to a NestJS one.

## Names

| ArchiPy | ArchiNest |
| --- | --- |
| `services/` | `controllers/` |
| `configs/containers.py` | `configs/containers/`, one Nest module for each domain |
| `BaseConfig()` and `set_global()` | `buildConfig(AppConfig)`, provided through dependency injection |
| `config.POSTGRES_SQLALCHEMY` | `config.POSTGRES` |
| `config.FASTAPI`, `config.UVICORN` | `config.HTTP` |
| `AppUtils.create_fastapi_app` | `AppUtils.createHttpApp` |
| `AppUtils.create_async_grpc_app` | `createGrpcApp` from `@archinest/grpc` |
| `@postgres_sqlalchemy_atomic` and its variants | `@Transactional()`, with a name for a further database |
| `@ttl_cache`, `@retry`, `@timeout`, `@timing` | `@TtlCache()`, `@Retry()`, `@Timeout()`, `@Timing()` |
| `SingletonMeta` | A Nest provider, or the `@Singleton()` decorator outside the container |
| `ports.py`, `adapters.py`, `mocks.py` | `RedisPort`, `RedisAdapter`, `RedisMock` |
| `BaseDTO`, `PaginationDTO` | `BaseDto`, `PaginationDto` |
| `archipy[redis]` | `@archinest/redis` |
| behave and testcontainers | Cucumber and testcontainers, with the same feature files |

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

There is no global configuration and no container object. A module registers the adapter, and Nest creates and closes
it. A class receives what it needs through its constructor. See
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
