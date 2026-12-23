---
title: Tutorials
description: Connect integrations, build application features and operate ArchiNest services.
---

# Tutorials

New to ArchiNest? The [Quickstart](../getting-started/quickstart.md) builds a small HTTP service on SQLite. Each guide
below stands on its own.

## Start here

These need no server. Their examples run as they are.

| Tutorial | What you can check | Packages |
| --- | --- | --- |
| [Load application settings](config_management.md) | An environment variable replaces a default, and a wrong value stops the start | `core` |
| [Cache a method](cache.md) | Repeated calls compute once | `core`, `redis` |
| [Save a user in SQLite](adapters/sqlite.md) | A change is committed and a duplicate insert is rolled back | `sqlite` |
| [Use Redis without a server](adapters/redis.md) | The mock answers like the adapter | `redis` |

For other integrations, the [package table](../getting-started/installation.md#packages) lists what to install. For a
class or a method, use the [API reference](../api_reference/index.md).

## Integrations { #adapters }

### Databases and search

- PostgreSQL with [Prisma](adapters/postgres_prisma.md) or with [TypeORM](adapters/postgres_typeorm.md)
- [MySQL](adapters/mysql.md), [SQLite](adapters/sqlite.md) and [StarRocks](adapters/starrocks.md)
- [Search Totals](adapters/search_totals.md) for paginated results with a total count
- [ScyllaDB](adapters/scylladb.md) for wide-column storage
- [Elasticsearch](adapters/elasticsearch.md) and [Elasticsearch Patterns](adapters/elasticsearch_patterns.md)

### Caches, files and secrets

- [Redis](adapters/redis.md) for caching, pub/sub, streams, search and locks
- [MinIO](adapters/minio.md) for object storage and presigned URLs
- [Vault](adapters/vault.md) for application secrets

### Messaging, workflows and external services

- [Kafka](adapters/kafka.md) for event streams and [Temporal](adapters/temporal.md) for workflows
- [Keycloak](adapters/keycloak.md) for authentication and authorization
- [Email](adapters/email.md) for outbound messages
- [Payment Gateways](adapters/payment_gateways.md) for Parsian and Saman payments

## Application patterns

- [Configuration](config_management.md): sections, environment variables, validation and secrets
- [Dependency Injection](dependency_injection.md): modules, ports and overrides in tests
- [Error Handling](error_handling.md): domain errors, filters and localised messages
- [Caching](cache.md): in process and in Redis
- [Scheduler](scheduler.md): jobs that run on one replica only
- [gRPC](grpc.md) and [Protobuf DTOs](models/protobuf_dtos.md)
- Helpers: [decorators](helpers/decorators.md), [interceptors](helpers/interceptors.md),
  [singleton](helpers/singleton.md) and [utilities](helpers/utils.md)

## Quality and operations

- [BDD Testing](testing_strategy.md): Cucumber scenarios against real services in containers
- [Architecture Linting](architecture_linting.md): reject an import that crosses the layers
- [Observability](observability.md): traces, metrics and logs with OpenTelemetry
- [Health Checks and Shutdown](health_checks.md)
- [Operating a User Service](production.md): pools, timeouts, retries and troubleshooting

## See also

- [API Reference](../api_reference/index.md)
- [Concepts](../getting-started/concepts.md)
