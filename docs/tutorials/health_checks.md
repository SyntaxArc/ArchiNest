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

## What adapters provide

| Adapter | Check | Result |
| --- | --- | --- |
| `TypeOrmAdapter` | `check(key, timeoutMs)` | `{ database: { status, latencyMs, code?, message? } }`, never throws |
| `RedisAdapter` | `check(key)`, `ping()` | `check` returns `{ redis: { status, mode, ... } }` and never throws |
| `KeycloakAdapter` | `check()` | `{ status, latencyMs, issuer?, error? }` |
| `KafkaProducerAdapter` | `validateHealthiness()` | Throws `UnavailableError` when the brokers do not answer |
| `ElasticsearchAdapter` | `ping()` | `boolean` |
| `ScyllaDBAdapter` | `healthCheck()` | `{ status: 'healthy' or 'unhealthy', latencyMs, error }` |

## Module wiring

An indicator extends `HealthIndicator` and returns `up` or `down`. These two use the ports, so they also work with the
in-memory replacements.

```ts title="src/configs/health/database.health.ts"
import { Injectable } from '@nestjs/common';
import { HealthIndicator } from '@archinest/observability';
import type { HealthIndicatorResult } from '@archinest/observability';
import { TypeOrmAdapterPort } from '@archinest/postgres-typeorm';

@Injectable()
export class DatabaseHealthIndicator extends HealthIndicator {
  readonly name = 'database';

  constructor(private readonly database: TypeOrmAdapterPort) {
    super();
  }

  async check(): Promise<HealthIndicatorResult> {
    const result = (await this.database.check(this.name))[this.name];
    return { status: result?.status === 'up' ? 'up' : 'down', details: { code: result?.code } };
  }
}
```

```ts title="src/configs/health/redis.health.ts"
import { Injectable } from '@nestjs/common';
import { HealthIndicator } from '@archinest/observability';
import type { HealthIndicatorResult } from '@archinest/observability';
import { RedisPort } from '@archinest/redis';

@Injectable()
export class RedisHealthIndicator extends HealthIndicator {
  readonly name = 'redis';

  constructor(private readonly redis: RedisPort) {
    super();
  }

  async check(): Promise<HealthIndicatorResult> {
    const result = (await this.redis.check(this.name))[this.name];
    return { status: result?.status === 'up' ? 'up' : 'down' };
  }
}
```

```ts title="src/configs/containers/probes.module.ts"
import { HealthModule } from '@archinest/observability';
import { DatabaseHealthIndicator } from '../health/database.health.js';
import { RedisHealthIndicator } from '../health/redis.health.js';

export const probesModule = HealthModule.register({
  readiness: [DatabaseHealthIndicator, RedisHealthIndicator],
  timeoutMs: 2000,
});
```

Import `probesModule` next to the database and Redis modules. It serves `GET /health/live` and `GET /health/ready`.
The options `path`, `livenessPath` and `readinessPath` change the URLs, and a global prefix also applies to them.
The routes are marked with [`@Public()`](../api_reference/helpers/decorators.md#core.Public), so the Keycloak guards
let your orchestrator through without a token. Pass `isPublic: false` to protect them.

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
| `HTTP__TIMEOUT_GRACEFUL_SHUTDOWN` | `-1` | Seconds after which `AppUtils.listen` closes the remaining connections. `-1` waits without limit |
| `HTTP__TIMEOUT_KEEP_ALIVE` | `5` | Seconds an idle keep-alive connection stays open |
| `GRPC__SHUTDOWN_GRACE_SECONDS` | `0` | Time for running calls to finish; `0` does not wait |
| `TEMPORAL__WORKER__GRACEFUL_SHUTDOWN_SECONDS` | `30` | Time for a Temporal worker to drain |

Set the orchestrator's termination grace period above these values. In a test, `await app.close()` runs the same hooks.

## See also

- [Observability](observability.md)
- [Operating a User Service](production.md)
