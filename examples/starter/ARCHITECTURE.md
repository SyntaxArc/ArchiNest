# Architecture

This starter follows ArchiPy's layer-first tree. A domain is a path segment under a layer, never a top-level directory. Where NestJS already has a primitive, ArchiNest configures it and does not wrap it.

## Layers

| Directory | Role | ArchiPy |
| --- | --- | --- |
| `src/configs/` | The config class and its sections, plus app bootstrap: `app.config.ts`, `cache.section.ts`, `persistence.section.ts`, `app.setup.ts` | `configs/` |
| `src/configs/containers/` | Nest modules that wire things up: one per domain (`user.module.ts`) and one per piece of infrastructure (`database.module.ts`, `caching.module.ts`, `identity.module.ts`, `telemetry.module.ts`, `probes.module.ts`, `config.module.ts`) | `containers.py` |
| `src/configs/health/` | Health indicators registered by `probes.module.ts` | — |
| `src/models/` | Data only: DTOs, entities, errors, types, Prisma schema and migrations | `models/` |
| `src/repositories/{domain}/` | Turns adapter results into repository DTOs | `repositories/` |
| `src/repositories/{domain}/adapters/` | The only place Prisma is used as a value | `adapters/` |
| `src/logics/{domain}/` | Business rules and the unit of work | `logics/` |
| `src/controllers/{domain}/v{n}/` | Thin versioned HTTP transport | `services/` |
| `src/helpers/` | Pure utilities, param decorators, interceptors | `helpers/` |
| `features/` | Acceptance tests, outside `src/` | `features/` |
| `fixtures/violations/` | Illegal code that lint must reject | none |

The one deliberate rename is `services/` to `controllers/`. Nothing here is called a service.

## Call flow

```
controller -> logic -> repository -> adapter -> Prisma
```

Nothing points upward. The only cross-domain edge is logic to logic: `OrderLogic` calls `UserLogic`.

## The user slice

| Step | File |
| --- | --- |
| Controller | `controllers/user/v1/user.controller.ts` (`UserV1Controller`, `@Controller({ path: 'users', version: '1' })`) |
| Logic | `logics/user/user.logic.ts` (`@Transactional()` on `createUser` and `deleteUser`) |
| Repository | `repositories/user/user.repository.ts` |
| Adapter | `repositories/user/adapters/user-postgres.adapter.ts` |
| Entity and mapping | `models/entities/user/user.entity.ts` and `user.prisma` |
| DTOs | `models/dtos/user/v1/user-rest.dto.ts`, `v1/user-domain.dto.ts`, `user-repository.dto.ts` |
| Errors | `models/errors/user.errors.ts` |
| Container | `configs/containers/user.module.ts` |

## The cross-domain rule, checked twice

`UserModule` provides `UserPostgresAdapter`, `UserRepository` and `UserLogic`, and exports only `UserLogic`.

- At runtime, Nest module encapsulation means a provider in `OrderModule` that asks for `UserRepository` fails at compile time. `src/configs/containers/containers.spec.ts` proves it.
- Statically, the preset's R3 policy rejects any import of another domain's repository from a logic.

Both gaps that remain are the DI escape hatches: `@Inject('TOKEN')`, `ModuleRef` and computed dynamic `import()`. R11 bans the first two outside adapters. Computed dynamic `import()` is not caught by any static tool.

## Unit of work

`@Transactional()` appears on logic methods that write. `PostgresModule` supplies the `TransactionRunner`, and a nested call reuses the open transaction. A logic calling another logic therefore never opens a second one. Adapters reach the ambient client through `PostgresAdapter.client`, which is the transaction client inside `@Transactional()` and the plain client outside it.

Read paths such as `UserLogic.getUser` carry no decorator. They run on the plain client, or on the caller's transaction when called from one.

## Entities and field hiding

An adapter builds an entity from a full row on the write path. Reads return response DTOs. `passwordHash` is stripped in the query with `omit`, so the hash never leaves the database on any user query, and the `User` entity has no such field. A narrower TypeScript type alone would not have removed it at runtime.

Soft delete is handled by the starter's own queries: reads filter `deletedAt: null`, and email and username uniqueness checks deliberately include deleted rows because the unique indexes do. Generic soft-delete filtering is a library non-goal in v0.1.

## DTO families

- REST input (`user-rest.dto.ts`): the wire body. `CreateUserRestInputDto` has no `actorId`, and validation drops one that a client sends.
- Domain (`v1/user-domain.dto.ts`): controller to logic, versioned. `CreateUserInputDto` adds `actorId`, which the controller takes from the verified token.
- Repository (`user-repository.dto.ts`): logic to repository, never versioned.

The order domain skips the REST DTO because its body maps one-to-one onto `CreateOrderInputDto`, which carries the validation decorators itself.

## Configuration

`AppConfig extends BaseConfig` holds every setting. `AppModule.register` loads it once and passes it to `ConfigModule.forRoot`, which makes it global. The modules in `configs/containers/` read their own sections from there, so they name only what a configuration cannot hold: the Prisma client, the entities, the guards. Environment variables use `SECTION__FIELD` and may be in `.env`. `process.env` is read only by `AppConfig` and, for the Prisma CLI, by `BaseConfig.load()` in `prisma.config.ts`. Tests pass `AppConfig.load({ env })` or override the provider.

## Database wiring

`configs/containers/database.module.ts` passes the generated `PrismaClient` class to `PostgresModule.forRoot`, which creates the client with the `@prisma/adapter-pg` driver adapter from the `POSTGRES` section. `PostgresModule` is global and registers `ClsModule`, so the application registers no `ClsModule` of its own. The wiring lives in `configs/` rather than in `app.module.ts` because the preset allows Prisma and `@archinest/postgres-prisma` value imports only in adapters and `configs/`.

## Schema layout

`src/models/schema.prisma` holds the generator and datasource and must sit at the schema root. Model files live beside their entities: `entities/user/user.prisma`, `entities/order/order.prisma`. `prisma.config.ts` points at `src/models`. Prisma 8 replaces the schema folder with a single contract file, so treat the per-domain layout as disposable. `src/models/migrations/` holds the SQL migration history.

## Enforcement

`.oxlintrc.json` extends `@archinest/lint-config` and copies its `boundaries` settings, because oxlint does not inherit `settings` through `extends`. Regenerate it with `npx archinest-lint-config` after upgrading the preset, then re-add `ignorePatterns` and the type-aware rules.

`fixtures/violations/` has one file per rule plus `expectations.json`. `scripts/check-violations.mjs` lints it and fails when lint passes, when an expected rule stops firing, or when an unexpected file starts failing. A broken preset therefore fails CI instead of passing silently.

## Runtime paths

TypeScript does not rewrite the `@/` alias, so `npm run build` runs `tsc-alias` after `tsc`. Vitest resolves the alias itself.
