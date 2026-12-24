---
title: Project Structure
description: Folder layout of an ArchiNest application, with the responsibility and naming rules of each layer.
---

# Project Structure

An ArchiNest application is arranged by layer first. A domain such as `user` or `order` is a folder inside each
layer, not a top-level folder. The layout below is that of
[`examples/starter`](https://github.com/SyntaxArc/ArchiNest/tree/master/examples/starter), a complete application.

This layout costs something: one domain spans several directories, and a repository and an adapter stand between the
logic and the database. It pays off with several domains or several developers. For one small domain, a single NestJS
service that uses the database client directly is simpler.

## Reference layout

```text
project-root/
├── src/
│   ├── main.ts
│   ├── app.module.ts
│   ├── configs/
│   │   ├── app.config.ts
│   │   ├── app.setup.ts
│   │   ├── containers/            user.module.ts, order.module.ts, database.module.ts, caching.module.ts
│   │   └── health/                health indicators
│   ├── models/
│   │   ├── dtos/{domain}/
│   │   │   ├── {domain}-repository.dto.ts
│   │   │   └── v1/                {domain}-domain.dto.ts, {domain}-rest.dto.ts
│   │   ├── entities/{domain}/     {domain}.entity.ts and the table description beside it
│   │   ├── errors/                {domain}.errors.ts
│   │   └── types/
│   ├── repositories/{domain}/
│   │   ├── adapters/              {domain}-postgres.adapter.ts, {domain}-cache.adapter.ts
│   │   └── {domain}.repository.ts
│   ├── logics/{domain}/           {domain}.logic.ts
│   ├── controllers/{domain}/v1/   {domain}.controller.ts
│   └── helpers/                   pure utilities, decorators, interceptors
├── features/                      acceptance tests
├── .oxlintrc.json
├── package.json
└── tsconfig.json
```

Unit tests are `*.spec.ts` files beside the source.

## Call flow

```mermaid
flowchart LR
    Controller --> Logic
    Logic --> Repository
    Repository --> Adapter
    Adapter --> Infrastructure[(Database, cache, APIs)]
    Logic -->|other domain| OtherLogic[Other logic]
```

Nothing points upward. The only edge between domains is from one logic to another.

## Layer responsibilities

| Directory | Responsibility |
| --- | --- |
| `configs/` | The `AppConfig` class, its own sections and the application setup |
| `configs/containers/` | Nest modules: one per domain and one per piece of infrastructure |
| `models/` | Data only: DTOs, entities, errors, types, schema and migrations |
| `repositories/{domain}/` | Combines adapters, applies caching and maps results to repository DTOs |
| `repositories/{domain}/adapters/` | Domain-specific wrappers around ArchiNest adapters; queries and driver errors |
| `logics/{domain}/` | Business rules and the unit of work (`@Transactional()`) |
| `controllers/{domain}/v{n}/` | Thin, versioned HTTP or gRPC transport |
| `helpers/` | Pure code: no I/O and no adapters |
| `features/` | Acceptance tests, outside `src/` |

The transport folder is `controllers/`, which is what Nest calls these classes. No class is called a service.

## Naming

| Kind | Class | File |
| --- | --- | --- |
| REST input DTO | `{Op}RestInputDto` | `models/dtos/{domain}/v1/{domain}-rest.dto.ts` |
| Domain input and output DTO | `{Op}InputDto`, `{Op}OutputDto` | `models/dtos/{domain}/v1/{domain}-domain.dto.ts` |
| Repository DTO | `{Action}CommandDto`, `{Action}QueryDto`, `{Domain}ResponseDto` | `models/dtos/{domain}/{domain}-repository.dto.ts` |
| Entity | `User` | `models/entities/{domain}/{domain}.entity.ts` |
| Error | `UserAlreadyExistsError` | `models/errors/{domain}.errors.ts` |
| Adapter | `UserPostgresAdapter` | `repositories/{domain}/adapters/{domain}-postgres.adapter.ts` |
| Repository | `UserRepository` | `repositories/{domain}/{domain}.repository.ts` |
| Logic | `UserLogic` | `logics/{domain}/{domain}.logic.ts` |
| Controller | `UserV1Controller` | `controllers/{domain}/v1/{domain}.controller.ts` |
| Module | `UserModule` | `configs/containers/{domain}.module.ts` |

A DTO file holds a family of classes, not one class. Adapters are named after their infrastructure.

## DTO families

- REST input is the body on the wire. Create it only when it differs from the domain input, for example because the
  caller's identity comes from a token and not from the body.
- Domain DTOs pass from the controller to the logic and back. They are versioned with the controller.
- Repository DTOs pass between the logic and the repository. They are never versioned.

## Rules

1. `models/` imports no repository, logic or controller.
2. Controllers import logics, never repositories or adapters.
3. A logic imports its own domain's repository and other domains' logics, never another domain's repository.
4. Repositories import no logic, controller or other domain's repository.
5. Only adapters and `configs/` import database and Redis clients as values. Type imports are allowed anywhere.
6. Logics import no HTTP exceptions or transport decorators. They throw domain errors.
7. Helpers are pure.
8. `process.env` is read only through `AppConfig`.
9. `@Transactional()` belongs on logic methods, on every method that writes.
10. There are no circular imports.
11. There are no string or symbol injection tokens and no `ModuleRef` outside adapters.

The [architecture lint preset](../tutorials/architecture_linting.md) checks these rules.

## Domain exports

A domain module exports its logic and nothing else. Nest then refuses to inject its repository into another module,
so the rule also holds at runtime.

```ts
import { Injectable, Module } from '@nestjs/common';

@Injectable()
export class UserRepository {}

@Injectable()
export class UserLogic {
  constructor(private readonly users: UserRepository) {}
}

@Module({ providers: [UserRepository, UserLogic], exports: [UserLogic] })
export class UserModule {}
```

To share data across domains, add a method to the logic and call it from the other logic. Both calls join one
transaction when the caller is `@Transactional()`.

## Adding a domain

Copy the `user` folders in `models/`, `repositories/`, `logics/` and `controllers/`, rename them, and import the new
module in `app.module.ts`. The linter reports the first import that crosses a domain.

## See also

- [Concepts](concepts.md)
- [Complete Example](complete_user_example.md)
- [Dependency Injection](../tutorials/dependency_injection.md)
- [BDD Testing](../tutorials/testing_strategy.md)
- [Configuration](../tutorials/config_management.md)
