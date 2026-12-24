---
title: FAQ
description: Answers to common questions about the architecture, adapters, configuration and tests of ArchiNest.
---

# FAQ

## Architecture

### When is ArchiNest the wrong choice?

For a small service with one domain. The structure spreads a domain over several folders and puts a repository and an
adapter between the logic and the database. The official NestJS recipes are simpler there. ArchiNest pays off with
several domains, several developers, or teams that also work on ArchiPy services.

### Do I have to use the whole structure?

No. The packages work in any NestJS application. You can start with the configuration and the exception filter, add one
adapter, and move business rules into logics later. The structure is only enforced once you add the
[lint preset](../tutorials/architecture_linting.md).

### Why is nothing called a service?

The word means business logic to a NestJS developer and transport to an ArchiPy developer. ArchiNest uses `controllers/`
for transport and `logics/` for business rules.

### What is the difference between a port and an adapter?

The port is an abstract class that says what can be done. The adapter does it with a real client. Your classes ask for the
port in the constructor, and the module decides which implementation they get. See
[Concepts](../getting-started/concepts.md#ports-and-adapters-in-practice).

### Can I use Fastify?

`AppUtils.createHttpApp` builds an Express application. The adapters, `@Transactional()`, the configuration and the errors do not
depend on the HTTP platform.

### Can I use it from a CommonJS project?

Yes, on Node 22.12 or later, which can load an ES module with `require()`. The packages themselves are ES modules, like
NestJS 12, and the guides use ES modules throughout.

## Adapters

### Prisma or TypeORM?

Both work with the same logic code, the same `@Transactional()` and the same search contract. Prisma gives you a generated client
and its own migrations, for PostgreSQL. TypeORM uses entity classes, has an in-memory adapter for unit tests, and also
covers MySQL, SQLite and StarRocks.

### How do I use two databases?

Register the second one with a name and choose it with `@Transactional('reports')`. The guides for
[Prisma](../tutorials/adapters/postgres_prisma.md) and [TypeORM](../tutorials/adapters/postgres_typeorm.md) show the
wiring. A transaction covers one database.

### Why does Nest not find my port?

The module of the adapter is not registered, or the class was imported with `import type`. A class used as an injection
token needs a normal import, because a type import disappears at compile time.

### Which adapters have a mock?

Redis, Keycloak and the TypeORM adapter. SQLite opens a real database in memory. For the others, `forTesting` takes your own
implementation of the port. Prefer a [real service in a container](../tutorials/testing_strategy.md) when the behaviour of
the service matters.

## Configuration

### Which value wins?

The defaults of the section, then the defaults of your class, then the `.env` file, then the environment, then
`customize()`. Each step overrides the one before. The
[full list](../tutorials/config_management.md#priority-order) has Vault and secret files too.

```ts
import { BaseConfig } from '@archinest/core';

class AppConfig extends BaseConfig {
  constructor() {
    super();
    this.HTTP.SERVE_PORT = 4000;
    this.REDIS.PORT = 6380;
  }

  override customize(): void {
    this.REDIS.CLIENT_NAME = `${this.APP_NAME}-cache`;
  }
}

const config = AppConfig.load({ env: { APP_NAME: 'orders', HTTP__SERVE_PORT: '5000' } });
console.log(config.HTTP.SERVE_PORT, config.REDIS.PORT, config.REDIS.CLIENT_NAME);
```

```text title="Output"
5000 6380 orders-cache
```

### Does it read `.env` files?

Yes, `.env` in the working directory. A class can name other files. See
[Configuration](../tutorials/config_management.md#environment-specific-configurations).

### Do I have to pass the configuration to every module?

No. `ConfigModule.forRoot(AppConfig)` sets it once, and `imports: [RedisModule]` is enough. Pass a section to `forRoot` only
to connect to a second server.

### Why are my error messages in Persian?

`LANGUAGE` is `FA` by default, as in ArchiPy. Set `LANGUAGE=EN`, or change the default in your configuration class. The error code is the same in both languages.

## Tests

### Do I need Docker?

Not for unit tests. The features and integration tests of a service start their databases with testcontainers and need a
Docker daemon.

### Why does constructor injection fail in Vitest?

Vitest compiles with esbuild, which emits no decorator metadata. Add `unplugin-swc` to `vitest.config.ts`, as this
repository does. See [BDD Testing](../tutorials/testing_strategy.md).

## See also

- [Concepts](../getting-started/concepts.md)
- [Installation](../getting-started/installation.md#troubleshooting)
- [Tutorials](../tutorials/index.md)
