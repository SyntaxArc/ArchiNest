---
title: PostgreSQL with TypeORM
description: API reference for TypeOrmModule, TypeOrmAdapter, the entity bases and the migration helpers.
---

# PostgreSQL with TypeORM

Import from `@archinest/postgres-typeorm`. [MySQL](mysql.md), [SQLite](sqlite.md) and [StarRocks](starrocks.md) build on the adapter documented here.

[Tutorial](../../tutorials/adapters/postgres_typeorm.md) · [`PostgresConfigSection`](../configs.md#core.PostgresConfigSection)

## Module

--8<-- "postgres-typeorm/typeorm.module.md"

## Ports

Depend on `TypeOrmAdapterPort` in application code.

--8<-- "postgres-typeorm/ports.md"

## Adapters

--8<-- "postgres-typeorm/adapters.md"

## Data source

Connection options, named databases and migrations.

--8<-- "postgres-typeorm/data-source.md"

## Entities

Base classes for PostgreSQL, one for each combination of columns.

--8<-- "postgres-typeorm/entities.md"

## Portable entities

Base classes for databases without `uuid` and `timestamptz` columns.

--8<-- "postgres-typeorm/portable.md"

## Search

--8<-- "postgres-typeorm/search.md"

## Mocks

In-memory stand-ins for unit tests.

--8<-- "postgres-typeorm/mocks.md"
