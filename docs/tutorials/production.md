---
title: Operating a User Service
description: Size PostgreSQL pools, set timeouts, bound retries, drain the process and find the cause of common failures.
---

# Operating a User Service

Use the [user service](../getting-started/complete_user_example.md) as a staging exercise. Give each environment its
own database and credentials.

## Budget connections

Every replica has its own pool of at most `POSTGRES__POOL__SIZE` plus `POSTGRES__POOL__MAX_OVERFLOW` connections, 20 and 1 by
default. Suppose PostgreSQL has 60 connections for this service. With four replicas and one extra replica during a rollout,
12 connections for each cap demand at 5 x 12 = 60. Keep room for migrations and background jobs, for example by using 10.

```bash
export POSTGRES__POOL__SIZE=9
export POSTGRES__POOL__MAX_OVERFLOW=1
export POSTGRES__APPLICATION_NAME=user-service
export POSTGRES__SYNCHRONIZE=false
```

`APPLICATION_NAME` shows in `pg_stat_activity`, so you can count the sessions of the service. Redis needs no pool size:
the adapter sends commands over one connection, plus one for each subscription.

A transaction holds a connection from its first statement until it commits. Do not call a slow external API inside an
`@Transactional()` method.

## Set timeouts

The PostgreSQL statement and lock timeouts are off by default, so a stuck query can hold a request for a long time.

```bash
export POSTGRES__CONNECT_TIMEOUT=3
export POSTGRES__POOL__TIMEOUT=5
export POSTGRES__STATEMENT_TIMEOUT_MS=5000
export POSTGRES__LOCK_TIMEOUT_MS=2000
export REDIS__SOCKET_CONNECT_TIMEOUT=2
export REDIS__SOCKET_TIMEOUT=1
export HTTP__TIMEOUT_GRACEFUL_SHUTDOWN=25
```

| Setting | Default | Limits |
| --- | --- | --- |
| `POSTGRES__CONNECT_TIMEOUT` | Not set | Opening a connection, in seconds |
| `POSTGRES__POOL__TIMEOUT` | `30` seconds | Waiting for a free connection |
| `POSTGRES__STATEMENT_TIMEOUT_MS` | Not set | One statement |
| `POSTGRES__LOCK_TIMEOUT_MS` | Not set | Waiting for a lock |
| `REDIS__SOCKET_CONNECT_TIMEOUT`, `REDIS__SOCKET_TIMEOUT` | `5`, `5` seconds | Connecting, and one command |

The user service reads its cache through `RedisPort`, so a read of one user fails while Redis is unavailable. To
fail open, read through `CacheService.getOrSet` in the cache adapter, see [Cache](cache.md): it logs a warning and
loads from PostgreSQL. Each read can then take up to the Redis command timeout first, and the database receives the
full read load. Size the pool with that in mind.

## Bound retries

Retry only a transient failure, only when the operation is safe to repeat, and only within the deadline of the request.
`@Retry` counts attempts, not extra retries, and its delay is in seconds. When the last attempt fails it throws
`ResourceExhaustedError` with the last error as `cause`.

```ts
import { DatabaseConnectionError, Retry, Timeout } from '@archinest/core';

export class UserReader {
  constructor(private readonly load: (uuid: string) => Promise<string>) {}

  @Timeout(2)
  @Retry({ maxRetries: 2, delay: 0.1, retryOn: [DatabaseConnectionError] })
  read(uuid: string): Promise<string> {
    return this.load(uuid);
  }
}
```

Put a retry outside `@Transactional()`, so that each attempt runs in a new transaction. Avoid stacking retries in the driver
and in the application. `@Timeout` stops waiting but does not cancel the query, so set the statement timeout too. A
write that timed out may have committed: use an idempotency key before you retry writes.

## Trace a slow lookup

Enable telemetry as in [Observability](observability.md), with `OTEL__TRACES_SAMPLE_RATIO=1` in staging. Create a user
and read it twice. The first read should show a SQL span and the second only Redis commands. If both query PostgreSQL,
check the cache key and the TTL before you increase the pool size. TypeORM spans need
`@opentelemetry/instrumentation-typeorm`; the `pg` and `ioredis` instrumentations are built in.

## Run the probes and drain

The user service has the probes of [Health Checks and Shutdown](health_checks.md). During a rollout:

1. Remove the replica from the load balancer and wait until it receives no new requests.
2. Send `SIGTERM`. Nest closes the server, then the database pool and Redis, and flushes telemetry. Some other
   adapters close earlier, see [Graceful shutdown](health_checks.md#graceful-shutdown).
3. Allow more than `HTTP__TIMEOUT_GRACEFUL_SHUTDOWN` before the process is killed.

Readiness does not turn down by itself when a signal arrives. Delay the signal, for example with a `preStop` sleep,
when your load balancer needs time to notice. Test with a request in flight: it should complete, the database sessions
should close and the last trace should arrive.

## Run migrations

Keep `SYNCHRONIZE` off and run migrations as a separate step before the new version starts. See
[PostgreSQL with TypeORM](adapters/postgres_typeorm.md#migrations).

## Troubleshooting

| Symptom | Check | Fix |
| --- | --- | --- |
| Startup fails with a `ConfigError` | The list of problems in the message | Correct the named `SECTION__FIELD` variables |
| Startup fails with `DatabaseConnectionError` | Host, port, password and `SSL_MODE` | Use a host that resolves inside the container network |
| `relation "users" does not exist` | Database name and schema | Run the migrations against that database |
| Startup fails with `CacheUnavailableError` | `REDIS__MASTER_HOST` and `REDIS__PORT` | Start Redis, or point at the right host |
| `Nest can't resolve dependencies of` | The provider named in the message | Provide it, export it, and import its class as a value |
| `found no TransactionRunner` | Module imports | Import the database module |
| 408 `DATABASE_TIMEOUT_ERROR` | Slow statements and locks | Shorten transactions and check indexes |
| 503 `DATABASE_CONNECTION_ERROR` | Server limits, network and pool size | Shorten transactions before adding connections |
| 409 `USER_ALREADY_EXISTS` | The username | Use another username |
| 409 `DATABASE_CONSTRAINT_ERROR` | The email, which is unique too. Two requests that register one username at the same moment end like this as well | Use another email or username |
| 404 on `/users` | The version prefix | Call `/v1/users` |
| Error messages are in Persian | `LANGUAGE` | Set `LANGUAGE=EN` |
| No traces arrive | `OTEL__IS_ENABLED`, endpoint, protocol, sample ratio | Preload `@archinest/observability/register` and set `OTEL_LOG_LEVEL=debug` |

The response body of a 5xx error hides its message and details. Find them in the logs.

## See also

- [Complete Example](../getting-started/complete_user_example.md)
- [Configuration](config_management.md)
- [Error Handling](error_handling.md)
