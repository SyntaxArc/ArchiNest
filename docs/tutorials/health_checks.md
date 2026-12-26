---
title: Health Checks and Shutdown
description: Liveness and readiness probes, health indicators for adapters and graceful shutdown.
---

# Health Checks and Shutdown

`HealthModule` from `@archinest/observability` mounts a liveness and a readiness endpoint. Liveness answers whether the
process is up and checks nothing by default. Readiness runs the indicators of your dependencies.

## Installation

```bash
npm install @archinest/observability @opentelemetry/api @nestjs/common @nestjs/core reflect-metadata rxjs
```

OpenTelemetry does not need to be enabled for the probes.

## Module wiring

List the adapters that the service depends on. `HealthModule` finds each one in the application and probes it.

```ts title="src/app.module.ts"
import { Module } from '@nestjs/common';
import { BaseConfig, ConfigModule } from '@archinest/core';
import { HealthModule } from '@archinest/observability';
import { TypeOrmAdapter, TypeOrmModule } from '@archinest/postgres-typeorm';
import { RedisAdapter, RedisModule } from '@archinest/redis';

export class AppConfig extends BaseConfig {}

@Module({
  imports: [
    ConfigModule.forRoot(AppConfig),
    TypeOrmModule,
    RedisModule,
    HealthModule.register({ readiness: [TypeOrmAdapter, RedisAdapter] }),
  ],
})
export class AppModule {}
```

The module serves `GET /health/live` and `GET /health/ready`. The options `path`, `livenessPath` and `readinessPath`
change the URLs, and a global prefix also applies to them. The routes are marked with
[`@Public()`](../api_reference/helpers/decorators.md#core.Public), so the Keycloak guards let your orchestrator through
without a token. Pass `isPublic: false` to protect them.

A check is named after its class, without `Adapter` or `Port` and in lower case: `typeorm` and `redis` above. A port
works as well as the adapter, so the same line holds in a test that uses the in-memory replacement. The checks of one
probe need different names, or the application does not start. To choose the name, or to probe a second database, give
the name and the token:

```ts
import { HealthModule } from '@archinest/observability';
import { getTypeOrmAdapterToken } from '@archinest/postgres-typeorm';
import { RedisPort } from '@archinest/redis';

export const probesModule = HealthModule.register({
  readiness: [{ name: 'reports', adapter: getTypeOrmAdapterToken('reports') }, RedisPort],
  timeoutMs: 2000,
});
```

## What adapters provide

`HealthModule` calls the first of these methods that the adapter has. A failing adapter is reported as `down`, with the
code of its error when the adapter gives one. Messages stay out of the report, because they can name hosts.

| Adapter | Method | Result |
| --- | --- | --- |
| `TypeOrmAdapter` | `check(key, timeoutMs)` | `{ database: { status, latencyMs, code?, message? } }`, never throws |
| `PostgresAdapter` (Prisma) | `check(key)` | `{ database: { status, latencyMs, code? } }`, never throws |
| `RedisAdapter` | `check(key)`, `ping()` | `check` returns `{ redis: { status, mode, ... } }` and never throws |
| `KeycloakAdapter` | `check()` | `{ status, latencyMs, issuer?, error? }` |
| `KafkaProducerAdapter` | `validateHealthiness()` | Throws `UnavailableError` when the brokers do not answer |
| `ElasticsearchAdapter` | `ping()` | `boolean` |
| `ScyllaDBAdapter` | `healthCheck()` | `{ status: 'healthy' or 'unhealthy', latencyMs, error }` |

You can call the same methods yourself, for example in a start-up script.

## Checks of your own

For anything else, extend `HealthIndicator` and return `up` or `down`. The class is created by Nest, so it can inject
what it needs.

```ts title="src/configs/health/disk.health.ts"
import { statfs } from 'node:fs/promises';
import { Injectable } from '@nestjs/common';
import { HealthIndicator } from '@archinest/observability';
import type { HealthIndicatorResult } from '@archinest/observability';

@Injectable()
export class DiskHealthIndicator extends HealthIndicator {
  readonly name = 'disk';

  async check(): Promise<HealthIndicatorResult> {
    const { bavail, blocks } = await statfs('.');
    const free = blocks === 0 ? 1 : bavail / blocks;
    return { status: free > 0.05 ? 'up' : 'down', details: { free: Math.round(free * 100) } };
  }
}
```

```ts
import { HealthModule } from '@archinest/observability';
import { TypeOrmAdapter } from '@archinest/postgres-typeorm';

export const probesWithDisk = HealthModule.register({ readiness: [TypeOrmAdapter, DiskHealthIndicator] });
```

## Reports

A probe answers 200 when every indicator is up and 503 otherwise, with the report as the body. Indicators run in
parallel. One that throws or takes longer than `timeoutMs` (3000 by default) counts as down, and only the error's class
name is shown unless `exposeErrors` is true.

`healthIndicator` builds an indicator from a function, and `HealthService` gives the same reports in code:

```ts
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { HealthModule, HealthService, healthIndicator } from '@archinest/observability';

const moduleRef = await Test.createTestingModule({
  imports: [
    HealthModule.register({
      readiness: [
        healthIndicator('cache', () => true),
        healthIndicator('billing', () => {
          throw new TypeError('connection refused by billing.example.com');
        }),
      ],
    }),
  ],
}).compile();

const report = await moduleRef.get(HealthService).readiness();
console.log(report.status);
for (const [name, check] of Object.entries(report.checks)) console.log(name, check.status, check.error ?? '');

await moduleRef.close();
```

```text title="Output"
down
cache up
billing down TypeError
```

Other built-in indicators are `MemoryHealthIndicator(maxHeapBytes)`, `TcpHealthIndicator(name, host, port)` and
`ObservabilityHealthIndicator`.

## Probes in an orchestrator

```yaml
livenessProbe:
  httpGet:
    path: /health/live
    port: 3000
readinessProbe:
  httpGet:
    path: /health/ready
    port: 3000
  periodSeconds: 5
  timeoutSeconds: 4
```

Keep dependencies out of liveness. A database outage would otherwise restart every healthy replica. Set the probe
timeout above `timeoutMs`.

## gRPC

ArchiNest does not register the `grpc.health.v1` service. If your orchestrator probes gRPC, serve it yourself. See
[gRPC](grpc.md).

## Graceful shutdown

`AppUtils.listen` enables Nest's shutdown hooks. With `NestFactory` call `app.enableShutdownHooks()`. On a termination
signal Nest runs the `onModuleDestroy` hooks, closes the server and then runs the `onApplicationShutdown` hooks.

The database pool and Redis close after the server, in `onApplicationShutdown`, and telemetry is flushed there. The
Kafka, Elasticsearch, email, MinIO, ScyllaDB and Temporal adapters close in `onModuleDestroy`, while requests can
still be running. Stop sending traffic to a replica before you signal it.

| Setting | Default | Effect |
| --- | --- | --- |
| `HTTP__TIMEOUT_GRACEFUL_SHUTDOWN` | unset | Seconds after which `AppUtils.listen` closes the remaining connections. Unset waits without limit |
| `HTTP__TIMEOUT_KEEP_ALIVE` | `5` | Seconds an idle keep-alive connection stays open |
| `GRPC__SHUTDOWN_GRACE_SECONDS` | `0` | Time for running calls to finish; `0` does not wait |
| `TEMPORAL__WORKER__GRACEFUL_SHUTDOWN_SECONDS` | `30` | Time for a Temporal worker to drain |

Set the orchestrator's termination grace period above these values. In a test, `await app.close()` runs the same hooks.

## See also

- [Observability](observability.md)
- [Operating a User Service](production.md)
