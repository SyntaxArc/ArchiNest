---
title: Lint Config
description: The lint rules of @archinest/lint-config and what each one enforces.
---

# Lint Config

`@archinest/lint-config` ships `oxlintrc.base.json`, the rule `archinest/no-string-di-token` and the command
`archinest-lint-config [file]`, which writes a configuration that extends the preset (`.oxlintrc.json` by default).
[Architecture Linting](../tutorials/architecture_linting.md) shows how to use it.

## Layers

A file's layer comes from its path. `{domain}` is one folder name.

| Layer | Path |
| --- | --- |
| adapter | `src/repositories/{domain}/adapters/**` |
| repository | `src/repositories/{domain}/**` |
| logic | `src/logics/{domain}/**` |
| controller | `src/controllers/{domain}/**` |
| model | `src/models/**` |
| helper | `src/helpers/**` |
| config | `src/configs/**` |
| entry | `src/*.ts` |

Any other file under `src/` is reported by `boundaries/no-unknown-files`.

## Rules

| Id | Enforces | Lint rule |
| --- | --- | --- |
| R1 | Models import no repository, adapter, logic or controller | `boundaries/dependencies` |
| R2 | Controllers import no repository or adapter | `boundaries/dependencies` |
| R3 | Logics import no adapter and no other domain's repository | `boundaries/dependencies` |
| R4 | Repositories and adapters import no logic, controller or other domain's repository | `boundaries/dependencies` |
| R5 | Database and Redis clients are imported as values only in adapters, configs and the root module; entities may import TypeORM | `no-restricted-imports` |
| R6 | Logics import no HTTP exceptions, transport decorators, `express`, `fastify` or `@nestjs/platform-*` | `no-restricted-imports` |
| R7 | Helpers import no repository, adapter, logic or controller, and no I/O module | `boundaries/dependencies`, `no-restricted-imports` |
| R8 | `process.env` is used only under `src/configs/` | `node/no-process-env` |
| R9 | `Transactional` from `@archinest/core` is imported only by logics | `no-restricted-imports` |
| R10 | There are no circular imports, type imports included | `import/no-cycle` |
| R11 | No string or symbol injection tokens and no `ModuleRef` outside adapters | `archinest/no-string-di-token`, `no-restricted-imports` |

The messages of R1 to R7, R9 and `ModuleRef` carry the rule id. R8, R10 and the token rule report their own message.

Two further boundaries have no id: logics import no controllers, and a controller of one domain imports no controller of
another.

## Restricted packages

R5 covers `@prisma/*`, generated Prisma clients, `pg`, `typeorm`, `ioredis`, `@archinest/postgres-prisma`,
`@archinest/postgres-typeorm` and `@archinest/redis`. Type imports are allowed. Files under `src/configs/` and files
directly under `src/`, such as `app.module.ts`, may import all of them as values. Files under `src/models/entities/`
may import `typeorm` and `@archinest/postgres-typeorm` as values.

R6 covers `@nestjs/common` names that start with `Http` or end with `Exception`, and `Controller`, `Get`, `Post`, `Put`,
`Patch`, `Delete`, `Req`, `Res`, `Request`, `Response`, `Body`, `Param`, `Query`, `Headers`, `UseGuards`, `UseFilters`,
`UseInterceptors`, `UsePipes`, `HttpCode`, `Header`, `Redirect` and `Version`.

R7 treats these as I/O: `fs`, `net`, `http`, `https`, `child_process` (with or without `node:`), `node:dgram`,
`node:dns`, `axios` and `undici`.

## Other checks

| Rule | Enforces |
| --- | --- |
| `correctness` category | oxlint's correctness rules |
| `import-order/order` | Builtin, external, `@archinest/*`, `@/` alias, then relative imports |
| `import-order/consistent-type-specifier-style` | Top-level `import type` |
| `import-order/no-duplicates` | One import statement for each module |
