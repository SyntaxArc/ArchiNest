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
│   ├── main.ts                    entry point
│   ├── app.module.ts              root module: configuration, infrastructure and domain modules
│   ├── configs/
│   │   ├── app.config.ts          AppConfig extends BaseConfig
│   │   └── containers/            one Nest module for each domain: user.module.ts, order.module.ts
│   ├── models/
│   │   ├── dtos/{domain}/
│   │   │   ├── v1/                {domain}-domain.dto.ts, versioned
│   │   │   └── {domain}-repository.dto.ts
│   │   ├── entities/              {domain}.entity.ts
│   │   └── errors/                {domain}.errors.ts
│   ├── repositories/{domain}/
│   │   ├── adapters/              {domain}-db.adapter.ts, {domain}-cache.adapter.ts
│   │   └── {domain}.repository.ts
│   ├── logics/{domain}/           {domain}-registration.logic.ts, {domain}-query.logic.ts
│   ├── controllers/{domain}/v1/   {domain}.controller.ts
│   └── helpers/                   pure utilities, decorators, interceptors
├── test/                          unit tests on the in-memory adapters
├── features/                      acceptance tests in Gherkin
├── .oxlintrc.json
├── package.json
└── tsconfig.json
```

The starter has only the `user` domain and no `helpers/`. Add a folder when you need it.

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
| `app.module.ts` | The root module. It imports the configuration, the infrastructure modules and the domain modules |
| `configs/` | The `AppConfig` class and its own sections |
| `configs/containers/` | Nest modules, one for each domain. A module is the dependency injection container of its domain |
| `models/` | Data only: DTOs, entities, errors and types |
| `repositories/{domain}/` | Combines adapters, applies caching and maps results to repository DTOs |
| `repositories/{domain}/adapters/` | Domain-specific wrappers around ArchiNest adapters; queries and driver errors |
| `logics/{domain}/` | Business rules and the unit of work (`@Transactional()`) |
| `controllers/{domain}/v{n}/` | Thin, versioned HTTP or gRPC transport |
| `helpers/` | Pure code: no I/O and no adapters |
| `test/` | Unit tests that run the domain on the in-memory adapters, outside `src/` |
| `features/` | Acceptance tests in Gherkin against real servers, outside `src/` |

The transport folder is `controllers/`, which is what Nest calls these classes. No class is called a service.

## Naming

| Kind | Class | File |
| --- | --- | --- |
| Domain input and output DTO | `UserRegistrationInputDto`, `UserOutputDto` | `models/dtos/{domain}/v1/{domain}-domain.dto.ts` |
| Repository DTO | `CreateUserCommandDto`, `SearchUsersQueryDto`, `UserResponseDto` | `models/dtos/{domain}/{domain}-repository.dto.ts` |
| Entity | `User` | `models/entities/{domain}.entity.ts` |
| Error | `UserAlreadyExistsError` | `models/errors/{domain}.errors.ts` |
| Adapter | `UserDbAdapter`, `UserCacheAdapter` | `repositories/{domain}/adapters/{domain}-db.adapter.ts` |
| Repository | `UserRepository` | `repositories/{domain}/{domain}.repository.ts` |
| Logic | `UserRegistrationLogic`, `UserQueryLogic` | `logics/{domain}/{domain}-registration.logic.ts` |
| Controller | `UserV1Controller` | `controllers/{domain}/v1/{domain}.controller.ts` |
| Module | `UserModule` | `configs/containers/{domain}.module.ts` |

A DTO file holds a family of classes, not one class. An adapter is named after what it wraps: the database or the
cache. A logic class is named after a use case, and a domain can have several.

## DTO groups

| Group | Names | Purpose | Versioned |
| --- | --- | --- | --- |
| Domain | `{Operation}InputDto`, `{Operation}OutputDto` | Pass between the client, the controller and the logic | Yes, with the controller |
| Repository | `{Action}CommandDto`, `{Action}QueryDto`, `{Domain}ResponseDto` | Pass between the logic, the repository and the adapters | No |

A command is a write, a query is a read, and a response is what an adapter or a repository returns.

## Rules

1. `models/` imports no repository, logic or controller.
2. Controllers import logics, never repositories or adapters.
3. A logic imports its own domain's repository and other domains' logics, never another domain's repository.
4. Repositories import no logic, controller or other domain's repository.
5. Only adapters, `configs/` and the root module import the database and Redis packages as values. An entity may
   import its ORM. Type imports are allowed anywhere.
6. Logics import no HTTP exceptions or transport decorators. They throw domain errors.
7. Helpers are pure.
8. `process.env` is read only through `AppConfig`.
9. `@Transactional()` belongs on logic methods, on every method that writes.
10. There are no circular imports.
11. There are no string or symbol injection tokens and no `ModuleRef` outside adapters.

The [architecture lint preset](../tutorials/architecture_linting.md) checks these rules as far as imports and
decorators show them. Which methods write is for a reviewer to see.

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

Copy the `user` files in `models/`, `repositories/`, `logics/`, `controllers/` and `configs/containers/`, rename
them, and import the new module in `app.module.ts`. The linter reports the first import that crosses a domain.

## See also

- [Concepts](concepts.md)
- [Complete Example](complete_user_example.md)
- [Dependency Injection](../tutorials/dependency_injection.md)
- [BDD Testing](../tutorials/testing_strategy.md)
- [Configuration](../tutorials/config_management.md)
