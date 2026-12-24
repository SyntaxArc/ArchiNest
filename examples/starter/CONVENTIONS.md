# Conventions

## Naming

| Kind | Class | File |
| --- | --- | --- |
| REST input DTO | `{Op}RestInputDto` | `models/dtos/{domain}/v1/{domain}-rest.dto.ts` |
| Domain input and output DTO | `{Op}InputDto`, `{Op}OutputDto` | `models/dtos/{domain}/v1/{domain}-domain.dto.ts` |
| Repository command, query, response | `{Action}CommandDto`, `{Action}QueryDto`, `{Domain}ResponseDto` | `models/dtos/{domain}/{domain}-repository.dto.ts` |
| Entity | `User extends DeletableEntity` | `models/entities/{domain}/{domain}.entity.ts`, with `{domain}.prisma` beside it |
| Error | `UserAlreadyExistsError` | `models/errors/{domain}.errors.ts` |
| Repository | `UserRepository` | `repositories/{domain}/{domain}.repository.ts` |
| Adapter | `UserPostgresAdapter` | `repositories/{domain}/adapters/{domain}-postgres.adapter.ts` |
| Logic | `UserLogic` | `logics/{domain}/{domain}.logic.ts` |
| Controller | `UserV1Controller` | `controllers/{domain}/v1/{domain}.controller.ts` |
| Container | `UserModule` | `configs/containers/{domain}.module.ts` |

The DTO suffix is `Dto`, not `DTO`. DTO files hold a whole family, not one class. Adapters are named for their infrastructure. Nothing is named `service`.

## Layer rules

1. `models/` imports no repository, logic or controller.
2. Controllers import logics, never repositories or adapters.
3. A logic imports its own domain's repository and other domains' logics. Never another domain's repository.
4. Repositories import neither logics nor controllers, nor another domain's repositories.
5. Only `repositories/*/adapters/` and `configs/` use Prisma or `@archinest/postgres-prisma` as values. Type imports are fine anywhere.
6. Logics import no HTTP exceptions, transport decorators or platform packages. They throw domain errors.
7. Helpers are pure: no I/O and no adapters.
8. `process.env` is read only through `buildConfig`.
9. `@Transactional()` appears only on logic methods. Put it on every method that writes. Reads that should join a caller's transaction need no decorator.
10. No circular imports, including type-only ones.
11. No string or symbol DI tokens and no `ModuleRef` outside adapters.

## Domain exports

A domain module exports its logic and nothing else. To share data across domains, add a logic method and call it from the other logic.

## Errors

Adapters map driver errors to domain errors and keep the original as `cause`. Logics throw domain errors. Controllers never catch and never map errors. A domain error subclasses the closest library error and sets a stable `code`.

## DTOs

- Create a `{Op}RestInputDto` only when the wire shape differs from the domain input, for example because identity comes from a token. Otherwise validate straight into `{Op}InputDto`.
- Never accept identity from a request body. Read it from the request context in a param decorator.
- Domain DTOs are versioned with the controller. Repository DTOs never are.
- Build DTOs with `Dto.from({ ... })` and explicit fields. Do not spread class instances.

## Entities and queries

- An entity is built only from a full row, in an adapter, on the write path.
- Read paths return `*ResponseDto`.
- Hide secrets in the query with `omit` or `select`. Never rely on a narrower type.
- Enable `strictNullChecks`: optional columns arrive as `T | null`.

## Imports

- Relative imports carry `.js`.
- Order: builtin, external, `@archinest/*`, `@/` alias, relative.
- Use `@/` across layers and relative paths within a layer, so a cross-layer import is visible in review.
- Use `import type` for types. `verbatimModuleSyntax` is on. Constructor parameter types used for DI must be value imports.

## Code style

- Source files carry no comments. Names and structure carry the meaning, and the Markdown files carry the rationale.
- Explicit return types on exported functions and public methods.
- `async`/`await`, no floating promises.

## Tests

- Unit tests are `*.spec.ts` beside the source. They test one logic's rules with the repository replaced through `overrideProvider` or a provider value. Do not deep-mock `PrismaClient`.
- Acceptance tests live in `features/*.feature.spec.ts` and drive the HTTP API against a real Postgres. Start from the public seam, assert observable behaviour, and use independent literals for expected values.
- Scenarios share no state. `ScenarioContext` stores per-scenario values and truncates the tables afterwards.

## Adding a domain

Copy the `user` slice, rename it, and register a container module in `app.module.ts`. The linter reports the first cross-domain shortcut.
