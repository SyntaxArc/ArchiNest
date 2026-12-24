---
title: Base SQL
description: API reference for the SQL contracts shared by the Prisma and TypeORM adapters.
---

# Base SQL

Import from `@archinest/core`. The core package holds the parts of the SQL adapters that need no driver: the error classes by driver code, pool settings, filter and sort rules, search totals and the transaction contract. The implementations live in [Prisma](postgres_prisma.md) and [TypeORM](postgres_typeorm.md).

[Tutorial](../../tutorials/adapters/search_totals.md) · [`PostgresConfigSection`](../configs.md#core.PostgresConfigSection)

## SQL adapter base

Shared by every relational adapter.

--8<-- "core/adapters.md"

## Transactions

`@Transactional()` opens a transaction or joins the one already open. `PostgresTransactional`, `MySQLTransactional`,
`SQLiteTransactional` and `StarRocksTransactional` are the same decorator, named after the database. See
[Transactions](../../tutorials/helpers/decorators.md#transactions).

--8<-- "core/transactions.md"
