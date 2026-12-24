---
title: Concepts
description: The layers of ArchiNest, the import rules, ports and adapters, and the unit of work.
---

# Concepts

ArchiNest is ArchiPy's architecture expressed in NestJS. One rule decides most questions: when NestJS already has a
primitive, ArchiNest configures it and does not wrap it. Modules, providers, guards, pipes and filters are the ones you
know.

## The four layers of the library

```mermaid
graph LR
    adapters -->|imports| helpers
    adapters -->|imports| models
    adapters -->|imports| configs
    helpers -->|imports| models
    helpers -->|imports| configs
    configs -->|imports| models
```

| Layer | Responsibility |
| --- | --- |
| **Configs** | Typed settings read from the environment and validated at startup |
| **Models** | Entities, DTOs, errors and types. Data only, no I/O |
| **Helpers** | Pure utilities, decorators, exception filters and interceptors |
| **Adapters** | Connections to databases, caches, queues and other services |

Everything that needs no driver is in `@archinest/core`. Each adapter is a package of its own, so a service installs only
the clients it uses.

### Configs

A configuration class extends `BaseConfig`. Every section is valid with its defaults, so a service sets only what it uses.

```ts title="src/configs/app.config.ts"
import { BaseConfig, buildConfig } from '@archinest/core';

export class AppConfig extends BaseConfig {
  constructor() {
    super();
    this.APP.NAME = 'orders';
  }
}

export const config = buildConfig(AppConfig, { REDIS__HOST: 'cache.example.com' });
console.log(config.APP.NAME, config.REDIS.HOST, config.REDIS.PORT);
```

```text title="Output"
orders cache.example.com 6379
```

The second argument is there for the example. Without it, `buildConfig` reads `process.env`.

### Models

- **Entities** extend a base such as `UpdatableEntity`, which declares `uuid`, `createdAt` and `updatedAt`.
- **DTOs** extend `BaseDto` and are validated with `class-validator`.
- **Errors** extend `BaseError`. An error has a stable code, an HTTP status and a gRPC status.
- **Types** are enumerations shared by the other layers.

### Helpers

Helpers hold no state of the application and open no connection. Examples are the `@Retry()` and `@TtlCache()`
decorators, `DatetimeUtils`, `JwtUtils` and the filter that turns an error into a response.

### Adapters

An adapter package contains:

- a **module** with `forRoot`, `forRootAsync` and `forTesting`
- a **port**, an abstract class that is also the injection token
- an **adapter**, the implementation that talks to the real service
- a **mock** where one is useful: `RedisMock`, `KeycloakMock` and the in-memory TypeORM adapter

## The layers of an application

An application built on ArchiNest has the same vocabulary, with the domain as a folder below each layer:

```mermaid
flowchart TD
    Client["Client (HTTP or gRPC)"]
    Controller["controllers/ (versioned transport)"]
    Logic["logics/ (business rules, @Transactional)"]
    Repository["repositories/ (data access)"]
    Adapter["repositories/*/adapters/ (infrastructure)"]
    External["Database, cache, queue"]

    Client --> Controller --> Logic --> Repository --> Adapter --> External
```

| Directory | Role |
| --- | --- |
| `configs/` | Configuration and dependency injection wiring |
| `models/` | DTOs, entities, errors and types |
| `helpers/` | Pure utilities of the application |
| `controllers/{domain}/v{n}/` | Thin, versioned transport |
| `logics/{domain}/` | Business rules and the unit of work |
| `repositories/{domain}/` | Data access, with its adapters in `adapters/` |

Nothing points upwards. The only edge between two domains goes from logic to logic: a logic never uses the repository of
another domain. Nothing is called a service, because the word means business logic to a NestJS developer and transport to
an ArchiPy developer.

[`@archinest/lint-config`](../tutorials/architecture_linting.md) checks these rules on every lint run, so a wrong import
fails before review.

## Ports and adapters

Application code depends on the abstract port. The module decides what stands behind it.

```ts title="src/logics/visit/visit.logic.ts"
import { Injectable } from '@nestjs/common';
import { RedisPort } from '@archinest/redis';

@Injectable()
export class VisitCounter {
  constructor(private readonly redis: RedisPort) {}

  visit(page: string): Promise<number> {
    return this.redis.strings.incrBy(`visits:${page}`);
  }
}
```

In production `RedisModule.forRoot` provides `RedisAdapter`. In a test `RedisModule.forTesting` provides `RedisMock`, and
the class stays the same:

```ts title="src/visit-counter.example.ts"
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { RedisModule } from '@archinest/redis';
import { VisitCounter } from './logics/visit/visit.logic.js';

const module = await Test.createTestingModule({
  imports: [RedisModule.forTesting()],
  providers: [VisitCounter],
}).compile();

const counter = module.get(VisitCounter);
await counter.visit('home');
console.log(await counter.visit('home'));
await module.close();
```

```text title="Output"
2
```

In a full application the port is used by an adapter below a repository, not by the logic itself.

## The unit of work

`@Transactional()` on a logic method runs the method in one transaction. When it returns, the transaction commits. When it
throws, everything it wrote is rolled back.

- A nested call to another `@Transactional()` method joins the open transaction. It never opens a second one by accident.
- Repositories need no session parameter. The adapter finds the open transaction of the current call.
- The decorator belongs on logic methods only. The lint preset rejects it elsewhere.
- With several databases, `@Transactional('reports')` picks one by name.

The decorator does not know which database is behind it. Prisma and TypeORM each provide their own runner, so the logic
does not change when the ORM does. See [Atomic transactions](../tutorials/helpers/decorators.md#atomic).

## Errors

Each layer has one job:

1. The adapter maps a driver error to an ArchiNest error and keeps the original as its `cause`.
2. The logic throws errors of its domain, such as `UserAlreadyExistsError`.
3. The controller neither catches nor maps.
4. The exception filter turns the error into a response with its code, status and a message in the configured language.

Server errors never expose their message or details to the client. See [Error Handling](../tutorials/error_handling.md).

## See also

- [Project Structure](project_structure.md)
- [Dependency Injection](../tutorials/dependency_injection.md)
- [Architecture Linting](../tutorials/architecture_linting.md)
- [Coming from ArchiPy](from_archipy.md)
