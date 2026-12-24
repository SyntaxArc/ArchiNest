---
title: Adapter Tutorials
description: Overview of the ArchiNest adapter tutorials and what every adapter package has in common.
---

# Adapter Tutorials

Start with [SQLite](sqlite.md) for a transaction without a server, or with [Redis](redis.md) and its mock. The
[adapter reference](../../api_reference/adapters/index.md) lists the package, the settings and the test double of each
integration.

## Available adapters

| Tutorial | Purpose | API |
| --- | --- | --- |
| [Email](email.md) | Outbound email over SMTP | [API](../../api_reference/adapters/email.md) |
| [Keycloak](keycloak.md) | Authentication and authorization | [API](../../api_reference/adapters/keycloak.md) |
| [Kafka](kafka.md) | Event streams | [API](../../api_reference/adapters/kafka.md) |
| [MinIO](minio.md) | S3-compatible object storage | [API](../../api_reference/adapters/minio.md) |
| [Payment Gateways](payment_gateways.md) | Online payments with Parsian and Saman | [API](../../api_reference/adapters/payment_gateways.md) |
| [PostgreSQL with Prisma](postgres_prisma.md) | Relational data with a generated client | [API](../../api_reference/adapters/postgres_prisma.md) |
| [PostgreSQL with TypeORM](postgres_typeorm.md) | Relational data with entities and migrations | [API](../../api_reference/adapters/postgres_typeorm.md) |
| [MySQL](mysql.md) | Relational data | [API](../../api_reference/adapters/mysql.md) |
| [SQLite](sqlite.md) | Relational data in a file or in memory | [API](../../api_reference/adapters/sqlite.md) |
| [StarRocks](starrocks.md) | Analytics | [API](../../api_reference/adapters/starrocks.md) |
| [Search Totals](search_totals.md) | Exact and estimated totals for a paginated search | [API](../../api_reference/adapters/base.md) |
| [ScyllaDB](scylladb.md) | Wide-column storage for ScyllaDB and Cassandra | [API](../../api_reference/adapters/scylladb.md) |
| [Elasticsearch](elasticsearch.md) | Full-text search and aggregations | [API](../../api_reference/adapters/elasticsearch.md) |
| [Elasticsearch Patterns](elasticsearch_patterns.md) | Build application queries and handle results | [API](../../api_reference/adapters/elasticsearch.md) |
| [Redis](redis.md) | Cache, pub/sub, streams, search and locks | [API](../../api_reference/adapters/redis.md) |
| [Temporal](temporal.md) | Durable workflows | [API](../../api_reference/adapters/temporal.md) |
| [Vault](vault.md) | Secrets, leases and encryption | [API](../../api_reference/adapters/vault.md) |

## What every adapter shares

```text
┌────────────────────────────────────────┐
│        Logics and repositories         │
└───────────────────┬────────────────────┘
                    │ depend on
┌───────────────────▼────────────────────┐
│                 Ports                  │
│     (abstract classes, DI tokens)      │
└───────────────────┬────────────────────┘
                    │ implemented by
┌───────────────────▼────────────────────┐
│           Adapters and mocks           │
└───────────────────┬────────────────────┘
                    │ connect to
┌───────────────────▼────────────────────┐
│            External systems            │
└────────────────────────────────────────┘
```

- **Settings** come from a section of `BaseConfig`, for example `REDIS__MASTER_HOST` for `REDIS.MASTER_HOST`.
- **`forRoot({ config })`** registers the adapter with settings you already have.
- **`forRootAsync({ inject, useFactory })`** builds the settings from other providers, usually from `AppConfig`.
- **`forTesting()`** provides a mock, or the port implementation you pass to it.
- **Connections** open when the application starts and close with it. Call `enableShutdownHooks()`, or use
  `AppUtils.listen`, which does it for you.
- **Errors** of the driver are mapped to ArchiNest errors. The original is the `cause`.

## Before you connect

Use a development instance of the service. Put its address and credentials in the environment of the process and keep
them out of version control. [Configuration](../config_management.md) explains `.env` files and Vault.

## Write your own adapter

1. Define an abstract class with the operations your application needs. It is the port and the injection token.
2. Implement it in a class that owns the client.
3. Provide it with `{ provide: MyPort, useClass: MyAdapter }`.
4. Implement the port in memory for unit tests, if the logic on top of it deserves them.

[Dependency Injection](../dependency_injection.md) has a complete example.

## See also

- [API Reference for adapters](../../api_reference/adapters/index.md)
- [All tutorials](../index.md)
