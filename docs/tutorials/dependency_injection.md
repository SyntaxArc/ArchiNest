---
title: Dependency Injection
description: Wire a repository into user lookup logic with NestJS, choose its implementation and override it in a test.
---

# Dependency Injection

ArchiNest has no container of its own. It uses NestJS dependency injection, and its adapter packages ship Nest
modules. This page builds a user lookup, runs it against a directory in memory, replaces the directory for one test
and then moves it to Redis.

## Installation

```bash
npm install @archinest/core @nestjs/common @nestjs/core reflect-metadata rxjs class-validator class-transformer
npm install --save-dev @nestjs/testing typescript@6.0.3 @types/node
```

`experimentalDecorators` and `emitDecoratorMetadata` must be on, as in the
[Quickstart](../getting-started/quickstart.md). Nest reads the constructor parameter types from that metadata, so
import an injected class as a value, not with `import type`.

## Ports as injection tokens

A port is an abstract class. It exists at runtime, so it can be an injection token, and no string token is needed.

```ts title="src/repositories/user/user-directory.port.ts"
export abstract class UserDirectory {
  abstract findName(id: string): Promise<string | null>;
}
```

```ts title="src/repositories/user/memory-user-directory.ts"
import { Injectable } from '@nestjs/common';
import { UserDirectory } from './user-directory.port.js';

@Injectable()
export class MemoryUserDirectory extends UserDirectory {
  private readonly names = new Map([['42', 'Ada']]);

  findName(id: string): Promise<string | null> {
    return Promise.resolve(this.names.get(id) ?? null);
  }
}
```

The logic asks for the port and does not know which implementation it receives.

```ts title="src/logics/user/user.logic.ts"
import { Injectable } from '@nestjs/common';
import { NotFoundError } from '@archinest/core';
import { UserDirectory } from '../../repositories/user/user-directory.port.js';

@Injectable()
export class UserLogic {
  constructor(private readonly directory: UserDirectory) {}

  async getName(id: string): Promise<string> {
    const name = await this.directory.findName(id);
    if (name === null) throw new NotFoundError({ id });
    return name;
  }
}
```

## Module wiring

The module chooses the implementation. It exports only the logic, so other modules cannot reach the directory.

```ts title="src/configs/containers/user.module.ts"
import { Module } from '@nestjs/common';
import { UserLogic } from '../../logics/user/user.logic.js';
import { MemoryUserDirectory } from '../../repositories/user/memory-user-directory.js';
import { UserDirectory } from '../../repositories/user/user-directory.port.js';

@Module({
  providers: [{ provide: UserDirectory, useClass: MemoryUserDirectory }, UserLogic],
  exports: [UserLogic],
})
export class UserModule {}
```

A command line entry point resolves the logic from an application context, without an HTTP server.

```ts title="src/main.ts"
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { UserModule } from './configs/containers/user.module.js';
import { UserLogic } from './logics/user/user.logic.js';

const app = await NestFactory.createApplicationContext(UserModule, { logger: false });
console.log(`Found ${await app.get(UserLogic).getName('42')}`);
await app.close();
```

```text title="Output"
Found Ada
```

## Providers

| Form | Use it when |
| --- | --- |
| `UserLogic` | The class is its own token |
| `{ provide: UserDirectory, useClass: MemoryUserDirectory }` | A port has one implementation chosen here |
| `{ provide: AppConfig, useFactory: () => buildConfig(AppConfig) }` | The value is built by code |
| `{ provide: UserDirectory, useExisting: MemoryUserDirectory }` | Two tokens must share one instance |
| `{ provide: UserDirectory, useValue: fake }` | A test supplies an object |

Providers are singletons by default. Prefer that: a request-scoped provider makes everything that depends on it
request-scoped too. For data of one request, use a request context such as the one in
[Observability](observability.md).

## Overriding providers in tests

`overrideProvider` replaces one token and leaves the module as it is. A new module reference has new instances, so the
change does not leak into other tests.

```ts title="test/override.ts"
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { UserModule } from '../src/configs/containers/user.module.js';
import { UserLogic } from '../src/logics/user/user.logic.js';
import { UserDirectory } from '../src/repositories/user/user-directory.port.js';

const replaced = await Test.createTestingModule({ imports: [UserModule] })
  .overrideProvider(UserDirectory)
  .useValue({ findName: () => Promise.resolve('Grace') })
  .compile();
const original = await Test.createTestingModule({ imports: [UserModule] }).compile();

console.log(await replaced.get(UserLogic).getName('42'));
console.log(await original.get(UserLogic).getName('42'));

await replaced.close();
await original.close();
```

```text title="Output"
Grace
Ada
```

## Use an adapter in a repository

Install `@archinest/redis` and `ioredis`. A second implementation of the same port reads from Redis. It injects
`RedisPort`, which the Redis module provides.

```ts title="src/repositories/user/adapters/redis-user-directory.ts"
import { Injectable } from '@nestjs/common';
import { RedisPort } from '@archinest/redis';
import { UserDirectory } from '../user-directory.port.js';

@Injectable()
export class RedisUserDirectory extends UserDirectory {
  constructor(private readonly redis: RedisPort) {
    super();
  }

  findName(id: string): Promise<string | null> {
    return this.redis.strings.get(`user:name:${id}`);
  }
}
```

`forRootAsync` builds the module from another provider, here the configuration. The logic does not change.

```ts title="src/configs/containers/redis-user.module.ts"
import { Module } from '@nestjs/common';
import { BaseConfig, buildConfig } from '@archinest/core';
import { RedisModule } from '@archinest/redis';
import { UserLogic } from '../../logics/user/user.logic.js';
import { RedisUserDirectory } from '../../repositories/user/adapters/redis-user-directory.js';
import { UserDirectory } from '../../repositories/user/user-directory.port.js';

export class AppConfig extends BaseConfig {}

@Module({ providers: [{ provide: AppConfig, useFactory: () => buildConfig(AppConfig) }], exports: [AppConfig] })
export class ConfigModule {}

@Module({
  imports: [
    RedisModule.forRootAsync({
      imports: [ConfigModule],
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({ config: config.REDIS }),
    }),
  ],
  providers: [{ provide: UserDirectory, useClass: RedisUserDirectory }, UserLogic],
  exports: [UserLogic],
})
export class RedisUserModule {}
```

The Redis module is global, so a real application imports it once at the root and not in each domain module. It closes
its connection when the application shuts down.

## Wiring errors

| Message contains | Cause |
| --- | --- |
| `Nest can't resolve dependencies of` | A provider is missing, or its module does not export it |
| `?` or `Object` as the unresolved parameter | The class was imported with `import type`, or the port is an interface |
| `@Transactional() on ... found no TransactionRunner` | No database module that provides an `TransactionRunner` is imported |

A unit of work is injected the same way as everything else: a database module provides `TransactionRunner`, and
`@Transactional()` asks for it. See [Decorators](helpers/decorators.md#atomic).

## See also

- [Project Structure](../getting-started/project_structure.md)
- [Configuration](config_management.md)
- [BDD Testing](testing_strategy.md)
- [Redis](adapters/redis.md)
