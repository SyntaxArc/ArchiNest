---
title: Complete Example
description: A user service built layer by layer with PostgreSQL through TypeORM, a Redis cache, a unit of work and an executed test.
---

# Complete Example

This page builds a user service that creates, reads and deletes users. PostgreSQL stores them through TypeORM, Redis
caches reads, the logic layer owns the transaction and the controller is versioned. The layout follows
[Project Structure](project_structure.md). At the end, the same classes run against in-memory infrastructure, so you
can check the rules without any server.

## Local setup

```bash
npm install @archinest/core @archinest/postgres-typeorm @archinest/redis typeorm pg ioredis \
  @nestjs/common @nestjs/core @nestjs/platform-express class-validator class-transformer reflect-metadata rxjs
npm install --save-dev typescript@6.0.3 @types/node @nestjs/testing
```

The `package.json` and `tsconfig.json` are those of the [Quickstart](quickstart.md). To run the service you need
PostgreSQL 13 or later and Redis on localhost. Create a database named `users` and pass its password as
`POSTGRES__PASSWORD`.

## Project layout

```text
src/
├── configs/
│   ├── app.config.ts
│   └── containers/          database.module.ts, caching.module.ts, user.module.ts
├── models/
│   ├── dtos/user/           user-repository.dto.ts, v1/user-domain.dto.ts
│   ├── entities/user/       user.entity.ts
│   └── errors/              user.errors.ts
├── repositories/user/
│   ├── adapters/            user-postgres.adapter.ts, user-cache.adapter.ts
│   └── user.repository.ts
├── logics/user/             user.logic.ts
├── controllers/user/v1/     user.controller.ts
├── app.module.ts
└── main.ts
test/
└── user-logic.ts
```

## Request lifecycle

```mermaid
sequenceDiagram
    participant Client
    participant Controller as UserV1Controller
    participant Logic as UserLogic
    participant Repository as UserRepository
    participant Cache as UserCacheAdapter
    participant Database as UserPostgresAdapter

    Client->>Controller: GET /v1/users/{uuid}
    Controller->>Logic: getUser(uuid)
    Logic->>Repository: findByUuid(uuid)
    Repository->>Cache: remember(uuid, load)
    alt cache hit
        Cache-->>Repository: cached user
    else cache miss
        Cache->>Database: findByUuid(uuid)
        Database-->>Cache: row or null
        Cache-->>Repository: user or null
    end
    Repository-->>Logic: UserResponseDto or null
    Logic-->>Controller: UserOutputDto, or UserNotFoundError
    Controller-->>Client: 200, or 404 from the exception filter
```

## Configuration

`BaseConfig` already has a `REDIS` section. `POSTGRES` is replaced with `TypeOrmConfigSection`, which adds the TypeORM
settings. Every field can be overridden with a `SECTION__FIELD` environment variable.

```ts title="src/configs/app.config.ts"
import { BaseConfig, LanguageType, TypeOrmConfigSection, buildConfig } from '@archinest/core';

export class AppConfig extends BaseConfig {
  override POSTGRES = new TypeOrmConfigSection();

  constructor() {
    super();
    this.APP.LANGUAGE = LanguageType.En;
    this.HTTP.PROJECT_NAME = 'user-service';
    this.POSTGRES.DATABASE = 'users';
    this.POSTGRES.SYNCHRONIZE = true;
  }
}

export const config = buildConfig(AppConfig);
```

!!! warning
    `SYNCHRONIZE` creates the tables at startup. Set `POSTGRES__SYNCHRONIZE=false` and use
    [migrations](../tutorials/adapters/postgres_typeorm.md#migrations) for data you want to keep.

## Entity

The [architecture lint preset](../tutorials/architecture_linting.md) lets `models/` import types from TypeORM, but not
values. So the entity is a plain class with an `EntitySchema` description, and the database module builds the schema.

```ts title="src/models/entities/user/user.entity.ts"
import type { EntitySchemaOptions } from 'typeorm';

export class UserRecord {
  uuid!: string;
  email!: string;
  username!: string;
  createdAt!: Date;
  updatedAt!: Date;
  deletedAt!: Date | null;
}

export const userSchema: EntitySchemaOptions<UserRecord> = {
  name: 'User',
  target: UserRecord,
  tableName: 'users',
  columns: {
    uuid: { type: 'uuid', primary: true },
    email: { type: 'text', unique: true },
    username: { type: 'text' },
    createdAt: { type: 'timestamptz', createDate: true },
    updatedAt: { type: 'timestamptz', updateDate: true },
    deletedAt: { type: 'timestamptz', deleteDate: true, nullable: true },
  },
};
```

A soft-deleted row keeps its email, so the same email cannot register again.

## DTOs

Domain DTOs pass between the controller and the logic and are versioned with the controller. Repository DTOs stay
inside the service and are never versioned.

```ts title="src/models/dtos/user/v1/user-domain.dto.ts"
import { IsEmail, IsString, Length } from 'class-validator';
import { BaseDto } from '@archinest/core';

export class CreateUserInputDto extends BaseDto {
  @IsEmail()
  email!: string;

  @IsString()
  @Length(3, 32)
  username!: string;
}

export class UserOutputDto extends BaseDto {
  uuid!: string;
  email!: string;
  username!: string;
  createdAt!: Date;
}
```

```ts title="src/models/dtos/user/user-repository.dto.ts"
import { BaseDto } from '@archinest/core';

export class CreateUserCommandDto extends BaseDto {
  email!: string;
  username!: string;
}

export class UserResponseDto extends BaseDto {
  uuid!: string;
  email!: string;
  username!: string;
  createdAt!: Date;
}
```

## Errors

Each domain error has a stable code. The base class sets the HTTP status.

```ts title="src/models/errors/user.errors.ts"
import { AlreadyExistsError, NotFoundError } from '@archinest/core';
import type { ErrorDetails, ErrorOptions } from '@archinest/core';

export class UserAlreadyExistsError extends AlreadyExistsError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super(details, { code: 'USER_ALREADY_EXISTS', message: 'User already exists', ...options });
  }
}

export class UserNotFoundError extends NotFoundError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super(details, { code: 'USER_NOT_FOUND', message: 'User not found', ...options });
  }
}
```

## Domain adapters

The database adapter depends on `TypeOrmAdapterPort`. The real `TypeOrmAdapter` and the in-memory one both implement
it. It turns a unique violation into the domain error, which covers two requests that register the same email at once.

```ts title="src/repositories/user/adapters/user-postgres.adapter.ts"
import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { DatabaseConstraintError, FilterOperationType } from '@archinest/core';
import { TypeOrmAdapterPort } from '@archinest/postgres-typeorm';
import { UserRecord } from '../../../models/entities/user/user.entity.js';
import { UserAlreadyExistsError } from '../../../models/errors/user.errors.js';

@Injectable()
export class UserPostgresAdapter {
  constructor(private readonly database: TypeOrmAdapterPort) {}

  async insert(email: string, username: string): Promise<UserRecord> {
    const record = Object.assign(new UserRecord(), {
      uuid: randomUUID(),
      email,
      username,
      updatedAt: new Date(),
      deletedAt: null,
    });
    try {
      return await this.database.create(record);
    } catch (error) {
      if (error instanceof DatabaseConstraintError) throw new UserAlreadyExistsError({ email }, { cause: error });
      throw error;
    }
  }

  async existsByEmail(email: string): Promise<boolean> {
    const found = await this.database.search(
      UserRecord,
      { filters: [{ field: 'email', operation: FilterOperationType.Equal, value: email }] },
      { withDeleted: true },
    );
    return found.items.length > 0;
  }

  findByUuid(uuid: string): Promise<UserRecord | null> {
    return this.database.getByUuid(UserRecord, uuid);
  }

  softDelete(uuid: string): Promise<boolean> {
    return this.database.softDelete(UserRecord, uuid);
  }
}
```

The cache adapter stores JSON, so it converts the date to text and back. A missing user is not cached. When Redis is
down, `getOrSet` logs a warning and calls the loader.

```ts title="src/repositories/user/adapters/user-cache.adapter.ts"
import { Injectable } from '@nestjs/common';
import { CacheService } from '@archinest/redis';
import { UserResponseDto } from '../../../models/dtos/user/user-repository.dto.js';

interface CachedUser {
  uuid: string;
  email: string;
  username: string;
  createdAt: string;
}

@Injectable()
export class UserCacheAdapter {
  constructor(private readonly cache: CacheService) {}

  async remember(uuid: string, load: () => Promise<UserResponseDto | null>): Promise<UserResponseDto | null> {
    const cached = await this.cache.getOrSet<CachedUser | null>(
      this.cache.key('user', uuid),
      async () => {
        const user = await load();
        return user === null ? null : { ...user, createdAt: user.createdAt.toISOString() };
      },
      { cacheNull: false },
    );
    return cached === null ? null : UserResponseDto.from({ ...cached, createdAt: new Date(cached.createdAt) });
  }

  async evict(uuid: string): Promise<void> {
    await this.cache.delete(this.cache.key('user', uuid));
  }
}
```

## Repository

The repository decides when to use the cache and maps records to response DTOs.

```ts title="src/repositories/user/user.repository.ts"
import { Injectable } from '@nestjs/common';
import { CreateUserCommandDto, UserResponseDto } from '../../models/dtos/user/user-repository.dto.js';
import type { UserRecord } from '../../models/entities/user/user.entity.js';
import { UserCacheAdapter } from './adapters/user-cache.adapter.js';
import { UserPostgresAdapter } from './adapters/user-postgres.adapter.js';

function toResponse({ uuid, email, username, createdAt }: UserRecord): UserResponseDto {
  return UserResponseDto.from({ uuid, email, username, createdAt });
}

@Injectable()
export class UserRepository {
  constructor(
    private readonly database: UserPostgresAdapter,
    private readonly cache: UserCacheAdapter,
  ) {}

  async create(command: CreateUserCommandDto): Promise<UserResponseDto> {
    return toResponse(await this.database.insert(command.email, command.username));
  }

  existsByEmail(email: string): Promise<boolean> {
    return this.database.existsByEmail(email);
  }

  findByUuid(uuid: string): Promise<UserResponseDto | null> {
    return this.cache.remember(uuid, async () => {
      const record = await this.database.findByUuid(uuid);
      return record === null ? null : toResponse(record);
    });
  }

  async delete(uuid: string): Promise<boolean> {
    const deleted = await this.database.softDelete(uuid);
    await this.cache.evict(uuid);
    return deleted;
  }
}
```

## Logic layer

The logic holds the rules and the unit of work. `@Transactional()` runs a method in one transaction.

```ts title="src/logics/user/user.logic.ts"
import { Injectable } from '@nestjs/common';
import { Transactional } from '@archinest/core';
import { CreateUserCommandDto } from '../../models/dtos/user/user-repository.dto.js';
import { UserOutputDto } from '../../models/dtos/user/v1/user-domain.dto.js';
import type { CreateUserInputDto } from '../../models/dtos/user/v1/user-domain.dto.js';
import { UserAlreadyExistsError, UserNotFoundError } from '../../models/errors/user.errors.js';
import { UserRepository } from '../../repositories/user/user.repository.js';

@Injectable()
export class UserLogic {
  constructor(private readonly users: UserRepository) {}

  @Transactional()
  async createUser({ email, username }: CreateUserInputDto): Promise<UserOutputDto> {
    if (await this.users.existsByEmail(email)) throw new UserAlreadyExistsError({ email });
    const user = await this.users.create(CreateUserCommandDto.from({ email, username }));
    return UserOutputDto.from(user);
  }

  async getUser(uuid: string): Promise<UserOutputDto> {
    const user = await this.users.findByUuid(uuid);
    if (user === null) throw new UserNotFoundError({ uuid });
    return UserOutputDto.from(user);
  }

  @Transactional()
  async deleteUser(uuid: string): Promise<void> {
    if (!(await this.users.delete(uuid))) throw new UserNotFoundError({ uuid });
  }
}
```

!!! note
    The cache entry is evicted before the transaction commits. A read that runs in between can cache the old row
    again, and it stays until its TTL ends. Keep the TTL short, or evict a second time after `deleteUser` returns.

## Controller

```ts title="src/controllers/user/v1/user.controller.ts"
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { UserLogic } from '../../../logics/user/user.logic.js';
import { CreateUserInputDto, UserOutputDto } from '../../../models/dtos/user/v1/user-domain.dto.js';

@Controller({ path: 'users', version: '1' })
export class UserV1Controller {
  constructor(private readonly users: UserLogic) {}

  @Post()
  create(@Body() input: CreateUserInputDto): Promise<UserOutputDto> {
    return this.users.createUser(input);
  }

  @Get(':uuid')
  get(@Param('uuid', ParseUUIDPipe) uuid: string): Promise<UserOutputDto> {
    return this.users.getUser(uuid);
  }

  @Delete(':uuid')
  @HttpCode(204)
  remove(@Param('uuid', ParseUUIDPipe) uuid: string): Promise<void> {
    return this.users.deleteUser(uuid);
  }
}
```

This example has no authentication. Protect the routes with [Keycloak](../tutorials/adapters/keycloak.md) before you
expose them.

## Module wiring

Infrastructure modules live in `configs/containers/`, the only place outside adapters where the lint preset allows
their value imports.

```ts title="src/configs/containers/database.module.ts"
import { EntitySchema } from 'typeorm';
import { TypeOrmModule } from '@archinest/postgres-typeorm';
import { userSchema } from '../../models/entities/user/user.entity.js';
import { config } from '../app.config.js';

export const databaseModule = TypeOrmModule.forRoot({
  config: config.POSTGRES,
  entities: [new EntitySchema(userSchema)],
});
```

```ts title="src/configs/containers/caching.module.ts"
import { RedisModule } from '@archinest/redis';
import { config } from '../app.config.js';

export const cachingModule = RedisModule.forRoot({
  config: config.REDIS,
  cache: { keyPrefix: 'user-service:', defaultTtlSeconds: 60 },
});
```

The domain module exports only its logic, so another domain cannot reach the repository.

```ts title="src/configs/containers/user.module.ts"
import { Module } from '@nestjs/common';
import { UserV1Controller } from '../../controllers/user/v1/user.controller.js';
import { UserLogic } from '../../logics/user/user.logic.js';
import { UserCacheAdapter } from '../../repositories/user/adapters/user-cache.adapter.js';
import { UserPostgresAdapter } from '../../repositories/user/adapters/user-postgres.adapter.js';
import { UserRepository } from '../../repositories/user/user.repository.js';

@Module({
  providers: [UserPostgresAdapter, UserCacheAdapter, UserRepository, UserLogic],
  controllers: [UserV1Controller],
  exports: [UserLogic],
})
export class UserModule {}
```

```ts title="src/app.module.ts"
import { Module } from '@nestjs/common';
import { cachingModule } from './configs/containers/caching.module.js';
import { databaseModule } from './configs/containers/database.module.js';
import { UserModule } from './configs/containers/user.module.js';

@Module({ imports: [databaseModule, cachingModule, UserModule] })
export class AppModule {}
```

## Entry point

`createHttpApp` adds validation and the exception filter. `listen` also turns on Nest's shutdown hooks, so the
database and Redis connections close when the process receives a termination signal.

```ts title="src/main.ts"
import 'reflect-metadata';
import { VersioningType } from '@nestjs/common';
import { AppUtils } from '@archinest/core';
import { AppModule } from './app.module.js';
import { config } from './configs/app.config.js';

const app = await AppUtils.createHttpApp(AppModule, config);
app.enableVersioning({ type: VersioningType.URI });
await AppUtils.listen(app, config);
```

```bash
npx tsc
POSTGRES__PASSWORD="$DB_PASSWORD" node dist/main.js
curl -X POST localhost:3000/v1/users -H 'content-type: application/json' \
  -d '{"email":"ada@example.com","username":"ada"}'
```

## Test without infrastructure

`InMemoryTypeOrmModule` provides `TypeOrmAdapterPort` and an `TransactionRunner` that rolls back on failure.
`RedisModule.forTesting()` provides an in-memory Redis. The adapters, repository and logic are the production classes.

```ts title="test/user-logic.ts"
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { BaseError } from '@archinest/core';
import { InMemoryTypeOrmModule } from '@archinest/postgres-typeorm';
import { RedisMock, RedisModule } from '@archinest/redis';
import { UserLogic } from '../src/logics/user/user.logic.js';
import { CreateUserInputDto } from '../src/models/dtos/user/v1/user-domain.dto.js';
import { UserCacheAdapter } from '../src/repositories/user/adapters/user-cache.adapter.js';
import { UserPostgresAdapter } from '../src/repositories/user/adapters/user-postgres.adapter.js';
import { UserRepository } from '../src/repositories/user/user.repository.js';

const moduleRef = await Test.createTestingModule({
  imports: [InMemoryTypeOrmModule.forRoot(), RedisModule.forTesting()],
  providers: [UserPostgresAdapter, UserCacheAdapter, UserRepository, UserLogic],
}).compile();
const logic = moduleRef.get(UserLogic);
const redis = moduleRef.get(RedisMock);

async function report(label: string, work: () => Promise<unknown>): Promise<void> {
  try {
    await work();
  } catch (error) {
    if (!(error instanceof BaseError)) throw error;
    console.log(`${label}: ${error.httpStatus} ${error.code}`);
  }
}

const input = CreateUserInputDto.from({ email: 'ada@example.com', username: 'ada' });
const created = await logic.createUser(input);
console.log(`created: ${created.username}`);

const read = await logic.getUser(created.uuid);
console.log(`read: ${read.email}, cached keys: ${(await redis.keys.keys('*')).length}`);

await report('second registration', () => logic.createUser(input));

await logic.deleteUser(created.uuid);
console.log(`deleted, cached keys: ${(await redis.keys.keys('*')).length}`);
await report('read after delete', () => logic.getUser(created.uuid));

await moduleRef.close();
```

```text title="Output"
created: ada
read: ada@example.com, cached keys: 1
second registration: 409 USER_ALREADY_EXISTS
deleted, cached keys: 0
read after delete: 404 USER_NOT_FOUND
```

`tsconfig.json` compiles only `src`, so give the test its own file and run it:

```json title="tsconfig.test.json"
{
  "extends": "./tsconfig.json",
  "compilerOptions": { "rootDir": ".", "outDir": "dist-test" },
  "include": ["src", "test"]
}
```

```bash
npx tsc -p tsconfig.test.json
node dist-test/test/user-logic.js
```

The in-memory adapter runs no SQL, so test queries, constraints and transactions against a real PostgreSQL as well.
See [BDD Testing](../tutorials/testing_strategy.md).

## See also

- [Operating a User Service](../tutorials/production.md)
- [Dependency Injection](../tutorials/dependency_injection.md)
- [PostgreSQL with TypeORM](../tutorials/adapters/postgres_typeorm.md) and [Redis](../tutorials/adapters/redis.md)
- [Error Handling](../tutorials/error_handling.md)
