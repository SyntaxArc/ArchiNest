---
title: API Reference
description: Every public export of the ArchiNest packages, with signatures, configuration defaults and links to the source.
---

# API Reference

Look up a signature, an option or a default value. The pages are generated from the packages, so they match the code. For
setup and complete examples, start with the [tutorials](../tutorials/index.md).

<button type="button" class="docs-find" hidden>Search documentation</button>

Search for a class such as `RedisAdapter` or a method such as `getOrSet`.

## Common lookups

| Symbol | Related |
| --- | --- |
| [`BaseConfig`](configs.md#core.BaseConfig) | [`ConfigModule`](configs.md#core.ConfigModule) and [all sections](configs.md#sections) |
| [`Transactional`](adapters/base.md#core.Transactional) | [`TransactionRunner`](adapters/base.md#core.TransactionRunner) and [propagation](adapters/base.md#core.TransactionPropagation) |
| [`RedisPort`](adapters/redis.md#redis.RedisPort) | [Resources](adapters/redis.md#resources) and [`RedisMock`](adapters/redis.md#redis.RedisMock) |
| [`TypeOrmAdapterPort`](adapters/postgres_typeorm.md#postgres-typeorm.TypeOrmAdapterPort) | [Entities](adapters/postgres_typeorm.md#entities) and [`SearchQuery`](adapters/base.md#core.SearchQuery) |
| [`AppUtils`](helpers/utils.md#core.AppUtils) | [`HttpConfigSection`](configs.md#core.HttpConfigSection) |
| [`BaseError`](models/errors.md#core.BaseError) | [`ApplicationExceptionFilter`](helpers/errors.md#core.ApplicationExceptionFilter) and [gRPC errors](grpc.md#errors) |
| [`TraceSpan`](observability.md#observability.TraceSpan) | [Metrics](observability.md#metrics) and [logging](observability.md#logging) |

## Packages

<div class="grid cards docs-entry-grid docs-api-grid" markdown="1">
<div class="card" markdown="1">

### Adapters

Ports and implementations for external services.

- [Adapter overview](adapters/index.md) and [Base SQL](adapters/base.md)
- PostgreSQL with [Prisma](adapters/postgres_prisma.md) and [TypeORM](adapters/postgres_typeorm.md), [MySQL](adapters/mysql.md), [SQLite](adapters/sqlite.md), [StarRocks](adapters/starrocks.md), [ScyllaDB](adapters/scylladb.md)
- [Redis](adapters/redis.md), [Elasticsearch](adapters/elasticsearch.md), [MinIO](adapters/minio.md)
- [Kafka](adapters/kafka.md), [Temporal](adapters/temporal.md), [Email](adapters/email.md)
- [Keycloak](adapters/keycloak.md), [Vault](adapters/vault.md), [Payment Gateways](adapters/payment_gateways.md)

</div>
<div class="card" markdown="1">

### Application

- [Configs](configs.md): settings and their defaults
- [gRPC](grpc.md): servers, clients and interceptors
- [Observability](observability.md): traces, metrics, logs and health
- [Lint Config](architecture_linting.md): the architecture rules

</div>
<div class="card" markdown="1">

### Helpers

[Helper overview](helpers/index.md)

- [Decorators](helpers/decorators.md) and [Interceptors](helpers/interceptors.md)
- [Errors](helpers/errors.md) and [Utils](helpers/utils.md)

</div>
<div class="card" markdown="1">

### Models

[Model overview](models/index.md)

- [DTOs](models/dtos.md), [Entities](models/entities.md), [Errors](models/errors.md), [Types](models/types.md)

</div>
</div>

## How to read an entry

- A class shows its constructor and public properties, then one heading for each method. Methods inherited from a base
  class that is not exported are listed with the class.
- A property followed by `=` has that default value.
- **Source** opens the declaration on GitHub.
- Only what a package exports is documented and supported. Anything else can change without notice.

## Stability

The packages follow semantic versioning. Before version 1.0 a minor version may change the public API. The
[changelog](../community/changelog/index.md) lists such changes.
