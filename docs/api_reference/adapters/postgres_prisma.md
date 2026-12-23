---
title: PostgreSQL with Prisma
description: API reference for PostgresModule, PostgresAdapter and the Prisma search helper.
---

# PostgreSQL with Prisma

Import from `@archinest/postgres-prisma`. The application owns the generated Prisma client; the package wires it into the unit of work.

[Tutorial](../../tutorials/adapters/postgres_prisma.md) · [`PostgresConfigSection`](../configs.md#core.PostgresConfigSection)

## Module

--8<-- "postgres-prisma/postgres.module.md"

## Ports

Injection tokens and the client type the package expects.

--8<-- "postgres-prisma/ports.md"

## Adapters

--8<-- "postgres-prisma/adapters.md"

## Search

Paginated search over a Prisma delegate.

--8<-- "postgres-prisma/search.md"

## Schema fragments

Entity columns for a `.prisma` file, matching the entity bases of `@archinest/core`.

--8<-- "postgres-prisma/schema.md"
