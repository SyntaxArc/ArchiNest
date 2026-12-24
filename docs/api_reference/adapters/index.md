---
title: Adapters
description: Overview of the ArchiNest adapter packages, their settings and test doubles.
---

# Adapters

Each package contains a module, a port and an adapter. Application code depends on the port. See the
[adapter tutorials](../../tutorials/adapters/index.md) for setup and examples.

## Packages

"Your own port" means that `forTesting` takes an implementation you write.

| API | Package | Settings | Test double |
| --- | --- | --- | --- |
| [Base SQL](base.md) | `@archinest/core` | [`PostgresConfigSection`](../configs.md#core.PostgresConfigSection) | Not needed |
| [PostgreSQL with Prisma](postgres_prisma.md) | `@archinest/postgres-prisma` | [`PostgresConfigSection`](../configs.md#core.PostgresConfigSection) | None |
| [PostgreSQL with TypeORM](postgres_typeorm.md) | `@archinest/postgres-typeorm` | [`PostgresConfigSection`](../configs.md#core.PostgresConfigSection) | `InMemoryTypeOrmModule` |
| [MySQL](mysql.md) | `@archinest/mysql` | [`MySQLConfigSection`](../configs.md#core.MySQLConfigSection) | `InMemoryTypeOrmAdapter` |
| [SQLite](sqlite.md) | `@archinest/sqlite` | [`SQLiteConfigSection`](../configs.md#core.SQLiteConfigSection) | `SQLiteModule.forTesting`, a real in-memory database |
| [StarRocks](starrocks.md) | `@archinest/starrocks` | [`StarRocksConfigSection`](../configs.md#core.StarRocksConfigSection) | `InMemoryTypeOrmAdapter` |
| [Redis](redis.md) | `@archinest/redis` | [`RedisConfigSection`](../configs.md#core.RedisConfigSection) | `RedisMock` |
| [Kafka](kafka.md) | `@archinest/kafka` | [`KafkaConfigSection`](../configs.md#core.KafkaConfigSection) | Your own port |
| [Keycloak](keycloak.md) | `@archinest/keycloak` | [`KeycloakConfigSection`](../configs.md#core.KeycloakConfigSection) | `KeycloakMock` |
| [MinIO](minio.md) | `@archinest/minio` | [`MinioConfigSection`](../configs.md#core.MinioConfigSection) | Your own port |
| [ScyllaDB](scylladb.md) | `@archinest/scylladb` | [`ScyllaDBConfigSection`](../configs.md#core.ScyllaDBConfigSection) | Your own port |
| [Elasticsearch](elasticsearch.md) | `@archinest/elasticsearch` | [`ElasticsearchConfigSection`](../configs.md#core.ElasticsearchConfigSection) | Your own port |
| [Temporal](temporal.md) | `@archinest/temporal` | [`TemporalConfigSection`](../configs.md#core.TemporalConfigSection) | Your own port |
| [Vault](vault.md) | `@archinest/vault` | [`VaultConfigSection`](../configs.md#core.VaultConfigSection) | Your own port |
| [Email](email.md) | `@archinest/email` | [`EmailConfigSection`](../configs.md#core.EmailConfigSection) | Your own port |
| [Payment Gateways](payment_gateways.md) | `@archinest/parsian-ipg`, `@archinest/saman-ipg` | [`ParsianShaparakConfigSection`](../configs.md#core.ParsianShaparakConfigSection), [`SamanShaparakConfigSection`](../configs.md#core.SamanShaparakConfigSection) | Your own port |

## Source code

Every package is a folder in [`packages/`](https://github.com/SyntaxArc/ArchiNest/tree/master/packages). The parts of the
SQL adapters that need no driver are in
[`packages/core/src/adapters`](https://github.com/SyntaxArc/ArchiNest/tree/master/packages/core/src/adapters).

!!! warning "Payment gateways"
    The Parsian and Saman packages are tested against stand-ins only, not against the real gateways. Try them with your
    own terminal before you take payments.
