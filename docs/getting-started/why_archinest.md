---
title: Why ArchiNest
description: What ArchiNest adds to NestJS, what it leaves alone, and when plain NestJS is the better choice.
---

# Why ArchiNest

NestJS gives you modules, dependency injection and an HTTP server. It leaves open how to configure a service, where a
transaction starts, what an error looks like to a client and which folder may import which. Every team answers these
questions again, and every service answers them a little differently.

ArchiNest answers them once. The answers come from [ArchiPy](https://github.com/SyntaxArc/ArchiPy), which does the same for
Python services.

## The same task, twice

A repository needs Redis. In plain NestJS you write the wiring yourself:

```ts title="src/plain/redis.module.ts"
import { Global, Inject, Module } from '@nestjs/common';
import type { OnApplicationShutdown } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';

@Global()
@Module({
  imports: [ConfigModule.forRoot()],
  providers: [
    {
      provide: 'REDIS',
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        new Redis({
          host: config.getOrThrow<string>('REDIS_HOST'),
          port: Number(config.get('REDIS_PORT') ?? 6379),
          password: config.get<string>('REDIS_PASSWORD'),
        }),
    },
  ],
  exports: ['REDIS'],
})
export class PlainRedisModule implements OnApplicationShutdown {
  constructor(@Inject('REDIS') private readonly redis: Redis) {}

  async onApplicationShutdown(): Promise<void> {
    await this.redis.quit();
  }
}
```

Then you add TLS, Sentinel, a mock for the tests and a health check, and do the same for the database and the queue. With
ArchiNest it is an import:

```ts title="src/app.module.ts"
import { Module } from '@nestjs/common';
import { BaseConfig, ConfigModule } from '@archinest/core';
import { ElasticsearchModule } from '@archinest/elasticsearch';
import { RedisModule } from '@archinest/redis';

class AppConfig extends BaseConfig {
  override APP_NAME = 'orders';
}

@Module({ imports: [ConfigModule.forRoot(AppConfig), RedisModule, ElasticsearchModule] })
export class AppModule {}
```

`REDIS__MASTER_HOST`, `REDIS__TLS__IS_ENABLED` or `REDIS__MODE=SENTINEL` in the environment do the rest. A wrong value
stops the service at startup, with a message that names it.

## What you get

| Question | Plain NestJS | ArchiNest |
| --- | --- | --- |
| Where do settings come from? | Each module gets its options from you | One typed, validated class. Every module reads its own section |
| How do secrets arrive? | You write a loader | From the environment, secret files or Vault, with one switch |
| Where does a transaction start? | A client or entity manager passed from method to method | `@Transactional()` on the logic. Repositories find the open transaction |
| What does an error look like? | An HTTP exception, often thrown from business code | A domain error with a stable code, an HTTP and a gRPC status, and a message in English or Persian |
| How do I test without a server? | You write a fake | `RedisMock`, `KeycloakMock` and in-memory databases behind the same port |
| Who keeps the layers apart? | Code review | The linter: a wrong import fails the build |
| How do I trace a method? | OpenTelemetry calls in the code | `@TraceSpan()`, `@MeasureDuration()` and `@CountCalls()` |

## Reasons to use it

- **Less wiring.** One import for each database, queue or service: PostgreSQL, MySQL, SQLite, StarRocks, Redis,
  Kafka, Elasticsearch, ScyllaDB, MinIO, Keycloak, Vault, Temporal, SMTP and the Iranian payment gateways Parsian and Saman.
- **You install what you use.** Each adapter is a package of its own. The core has no driver.
- **It is still NestJS.** Modules, providers, guards, pipes and filters stay as you know them. You can add ArchiNest to one
  module of a running service.
- **Business code stays clean.** Logic depends on ports. Changing Prisma for TypeORM does not touch it.
- **Behaviour is tested against real servers.** The databases, Kafka, Redis, Keycloak, Temporal and the others run in
  containers for the Cucumber features, and most of the scenarios are ArchiPy's own.
- **One convention for Python and Node.** A team with ArchiPy services finds the same layers, variable names, error codes
  and decorators here. A password hashed by one verifies in the other, and a keyed Kafka message goes to the same partition.

## When not to use it

ArchiNest adds structure, and structure has a price. Use plain NestJS when:

- the service has one domain and a few endpoints, and will stay that way
- you need a driver feature every day that the adapter does not have. The adapter gives you the client, but then it helps
  you little
- you cannot use Node.js 22 or NestJS 12

ArchiNest is also young: it has no 1.0 release yet, and a minor version may contain a breaking change. The
[changelog](../community/changelog/index.md) names each one.

## See also

- [Quickstart](quickstart.md)
- [Concepts](concepts.md)
- [Coming from ArchiPy](from_archipy.md)
- [FAQ](../community/faq.md)
