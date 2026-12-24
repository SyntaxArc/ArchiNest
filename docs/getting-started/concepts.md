---
title: Concepts
description: The four-layer Clean Architecture of ArchiNest, its import rules, ports and adapters, and the unit of work.
---

# Concepts

ArchiNest organises every application into the four layers of ArchiPy. The layers and their import rules are the
foundation of a service that stays easy to change and to test.

Where NestJS already has a primitive, ArchiNest configures it and does not wrap it: modules, providers, guards, pipes and
filters are the ones you know.

## The four layers

```mermaid
graph LR
    adapters -->|imports| helpers
    adapters -->|imports| models
    adapters -->|imports| configs
    helpers -->|imports| models
    helpers -->|imports| configs
    configs -->|imports| models
```

| Layer | Directory | Responsibility |
| --- | --- | --- |
| **Configs** | `configs/` | Typed settings read from the environment and validated at startup |
| **Models** | `models/` | Entities, DTOs, errors and types. Data structures only |
| **Helpers** | `helpers/` | Pure utilities: decorators, interceptors, filters, JWT, passwords, dates |
| **Adapters** | `adapters/` | Connections to databases, caches, queues and other services |

!!! warning
    Imports flow inwards only: `models ← configs ← helpers ← adapters`. An inner layer never imports from an outer one.
    [`@archinest/lint-config`](../tutorials/architecture_linting.md) fails the lint run when one does.

The first three layers need no driver and are in `@archinest/core`. Each adapter is a package of its own, so a service
installs only the clients it uses.

## Layer details

### Configs

One class extends `BaseConfig` and holds the settings of the whole service. Values come from the environment or a `.env`
file. Every section has working defaults, so a service sets only what it uses.

```ts title="src/configs/app.config.ts"
import { BaseConfig } from '@archinest/core';

export class AppConfig extends BaseConfig {
  override APP_NAME = 'my-service';
  DEBUG = false;
}
```

`ConfigModule.forRoot` makes it the global configuration. Every ArchiNest module reads its own section from there, so an
import needs no options:

```ts title="src/app.module.ts"
import { Module } from '@nestjs/common';
import { ConfigModule } from '@archinest/core';
import { RedisModule } from '@archinest/redis';
import { AppConfig } from './configs/app.config.js';

@Module({ imports: [ConfigModule.forRoot(AppConfig), RedisModule] })
export class AppModule {}
```

`APP_NAME` also fills `OTEL.SERVICE_NAME`, `HTTP.PROJECT_NAME`, `AUTH.JWT.ISSUER` and `TEMPORAL.CLIENT_IDENTITY` when they
are not set. See [Configuration Management](../tutorials/config_management.md).

### Models

The models layer contains **data structures only**: no I/O and no business logic.

- **Entities** extend a base such as `UpdatableEntity`, which declares `uuid`, `createdAt` and `updatedAt`.
- **DTOs** extend `BaseDto` and carry data across a layer boundary.
- **Errors** extend `BaseError`. An error has a stable code, an HTTP status and a gRPC status.
- **Types** are enumerations shared by the other layers.

DTOs are divided into two groups:

| Group | Purpose | Location | Versioned |
| --- | --- | --- | --- |
| **Domain DTOs** | Cross the service boundary, between client and service | `models/dtos/{domain}/v{n}/` | Yes |
| **Repository DTOs** | Internal, between logic, repository and adapter | `models/dtos/{domain}/` | No |

```ts title="src/models/dtos/user/v1/user.dto.ts"
import { IsEmail } from 'class-validator';
import { BaseDto } from '@archinest/core';

export class RegisterUserInputDto extends BaseDto {
  @IsEmail()
  email!: string;
}

export class RegisterUserOutputDto extends BaseDto {
  uuid!: string;
}
```

### Helpers

Helpers hold no state of the application and open no connection.

| Directory | Contents |
| --- | --- |
| `helpers/utils/` | `JwtUtils`, `PasswordUtils`, `TotpUtils`, `DatetimeUtils`, `StringUtils`, `FileUtils` |
| `helpers/decorators/` | `@Retry`, `@Timeout`, `@Timing`, `@TtlCache`, `@Singleton` and the deprecation decorators |
| `helpers/interceptors/` | Interceptors, such as the one that turns an error in an event stream into an event |
| `helpers/app/` | `AppUtils`, which builds an HTTP application from the `HTTP` section |

### Adapters

Adapters follow the **ports and adapters** pattern. An adapter package contains:

- a **port**: an abstract class that says what the adapter can do, and is also the injection token
- an **adapter**: the implementation that talks to the real service
- a **mock** where one is useful: `RedisMock`, `KeycloakMock` and the in-memory TypeORM adapter
- a **module** that provides them

Your code imports the port. The implementation behind it can change without a change in the code that uses it.

## Architectural flow

```mermaid
flowchart TD
    Client["Client (HTTP or gRPC)"]
    Container["configs/containers/ (modules)"]
    Controller["controllers/ (HTTP and gRPC endpoints)"]
    Logic["logics/ (business rules and unit of work)"]
    Repository["repositories/ (data access)"]
    DomainAdapter["repositories/{domain}/adapters/ (domain-specific)"]
    ArchiNestAdapter["ArchiNest adapters (database, cache, queue)"]
    Models["models/ (entities, DTOs, errors)"]
    Configs["configs/app.config.ts (BaseConfig)"]
    Client --> Controller
    Container -->|injects| Controller
    Controller --> Logic
    Logic -->|may call| Logic
    Logic --> Repository
    Repository --> DomainAdapter
    DomainAdapter --> ArchiNestAdapter
    ArchiNestAdapter --> Models
    ArchiNestAdapter --> Configs
    Logic --> Models
    Controller --> Models
```

A request passes through five places, and each has one job:

| Step | Job |
| --- | --- |
| **Controller** | Receives the request, checks the DTO, calls one logic. ArchiPy calls this folder `services/` |
| **Logic** | Applies the business rules in one transaction |
| **Repository** | Decides where data comes from: the database, the cache or another service |
| **Domain adapter** | Writes the queries of one domain |
| **ArchiNest adapter** | Owns the connection, the pool and the transaction |

[Project Structure](project_structure.md) shows the folders with their files.

## Ports and adapters in practice

```text
Production:  VisitRepository → RedisAdapter (real Redis)
Test:        VisitRepository → RedisMock    (no server needed)
```

The repository depends on the abstract port:

```ts title="src/repositories/visit/visit.repository.ts"
import { Injectable } from '@nestjs/common';
import { RedisPort } from '@archinest/redis';

@Injectable()
export class VisitRepository {
  constructor(private readonly redis: RedisPort) {}

  add(page: string): Promise<number> {
    return this.redis.strings.incrBy(`visits:${page}`);
  }
}
```

In a test, `RedisModule.forTesting()` puts `RedisMock` behind the port and the class stays the same:

```ts title="src/visit-repository.example.ts"
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { RedisModule } from '@archinest/redis';
import { VisitRepository } from './repositories/visit/visit.repository.js';

const module = await Test.createTestingModule({
  imports: [RedisModule.forTesting()],
  providers: [VisitRepository],
}).compile();

const visits = module.get(VisitRepository);
await visits.add('home');
console.log(await visits.add('home'));
await module.close();
```

```text title="Output"
2
```

## Unit of work

The **logic layer** is the boundary of the unit of work. A logic method with `@Transactional()` runs in one transaction. It
commits when the method returns and rolls back when it throws.

```text
Controller  →  Logic (@Transactional)  →  Repository  →  Adapter  →  DB
                 ↑______________commit / rollback______________↑
```

```ts title="src/repositories/user/user.repository.ts"
export abstract class UserRepository {
  abstract existsByEmail(email: string): Promise<boolean>;
  abstract create(email: string): Promise<{ uuid: string }>;
}
```

```ts title="src/logics/user/user-registration.logic.ts"
import { Injectable } from '@nestjs/common';
import { AlreadyExistsError, Transactional } from '@archinest/core';
import { RegisterUserInputDto, RegisterUserOutputDto } from '../../models/dtos/user/v1/user.dto.js';
import { UserRepository } from '../../repositories/user/user.repository.js';

@Injectable()
export class UserRegistrationLogic {
  constructor(private readonly users: UserRepository) {}

  @Transactional()
  async registerUser({ email }: RegisterUserInputDto): Promise<RegisterUserOutputDto> {
    if (await this.users.existsByEmail(email)) throw new AlreadyExistsError({ resourceType: 'user' });
    return RegisterUserOutputDto.from(await this.users.create(email));
  }
}
```

Repositories need no session argument: the adapter finds the open transaction of the current call.

How logic classes work together:

- A logic **may call another logic**. A nested `@Transactional()` call joins the open transaction.
- When a nested call fails, the whole transaction rolls back, even if the outer method caught the error. With
  `@Transactional({ savepoint: true })` only the nested part is rolled back and the outer transaction stays usable.
  StarRocks has no savepoints.
- A logic **never imports the repository of another domain**. It asks the logic of that domain:

```text
✅ OrderCreationLogic → UserQueryLogic → UserRepository
❌ OrderCreationLogic → UserRepository (skips the domain boundary)
```

`@Transactional()` uses the default database. `@PostgresTransactional`, `@MySQLTransactional`, `@SQLiteTransactional` and
`@StarRocksTransactional` name it, as ArchiPy's `postgres_sqlalchemy_atomic` does. See
[Transactions](../tutorials/helpers/decorators.md#transactions).

## Errors

1. The adapter maps a driver error to an ArchiNest error and keeps the original as its `cause`.
2. The logic throws the errors of its domain, such as `UserAlreadyExistsError`.
3. The controller neither catches nor maps.
4. The exception filter turns the error into a response with its code, its status and a message in the configured language.

A server error never shows its message or details to the client. See [Error Handling](../tutorials/error_handling.md).

## Design philosophy

ArchiNest gives you standard building blocks and does not force one style. The same components work in a layered, a
hexagonal, a clean or a domain-driven design, and in one service or many.

## See also

- [Quickstart](quickstart.md)
- [Project Structure](project_structure.md)
- [Configuration Management](../tutorials/config_management.md)
- [Dependency Injection](../tutorials/dependency_injection.md)
- [Testing Strategy](../tutorials/testing_strategy.md)
- [Coming from ArchiPy](from_archipy.md)
