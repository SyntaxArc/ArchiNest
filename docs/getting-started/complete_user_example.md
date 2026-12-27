---
title: Complete Example
description: A user service built layer by layer, with PostgreSQL through TypeORM, a Redis cache, a unit of work, health probes and tests.
---

# Complete Example

This page goes through every layer of an ArchiNest application for a `user` domain, from the entity to the HTTP
endpoint and `main.ts`. The service registers users, reads one and searches them. PostgreSQL stores them through
TypeORM, Redis caches reads and the logic layer owns the transaction. The layout follows
[Project Structure](project_structure.md).

The same application is in the repository as
[`examples/starter`](https://github.com/SyntaxArc/ArchiNest/tree/master/examples/starter), with its tests and a
Docker Compose file.

## Local setup

!!! warning "Before version 0.2.0 is on npm"
    These pages describe 0.2.0, which is not on npm yet. `npm install` gives 0.1.0, where the configuration and the
    modules are set up differently; see [Upgrading from 0.1.0](../community/changelog/0/0.2.0.md#upgrading-from-010).

Start a PostgreSQL and a Redis that you can throw away. The password below is for this local demo only, and `app` is
the database name that the configuration uses when you set none.

```bash
mkdir user-service && cd user-service
npm init -y
npm pkg set type=module
npm install @archinest/core @archinest/postgres-typeorm @archinest/redis @archinest/observability typeorm pg \
  @nestjs/common @nestjs/core @nestjs/platform-express class-validator class-transformer reflect-metadata rxjs
npm install --save-dev typescript@6.0.3 @types/node @nestjs/testing
docker run --rm -d --name user-demo-db -p 127.0.0.1:5432:5432 -e POSTGRES_PASSWORD=docs -e POSTGRES_DB=app postgres:17-alpine
docker run --rm -d --name user-demo-redis -p 127.0.0.1:6379:6379 redis:8-alpine
export POSTGRES__PASSWORD=docs
export POSTGRES__SYNCHRONIZE=true
```

The `tsconfig.json` is that of the [Quickstart](quickstart.md). Save each block below under the path in its title, and
keep the two exports in the shell that runs the service.

!!! warning
    `POSTGRES__SYNCHRONIZE=true` creates the tables at startup. Leave it off and use
    [migrations](../tutorials/adapters/postgres_typeorm.md#migrations) for data you want to keep.

## Project layout

```text
src/
├── main.ts
├── app.module.ts
├── configs/
│   ├── app.config.ts
│   └── containers/user.module.ts
├── models/
│   ├── dtos/user/
│   │   ├── v1/user-domain.dto.ts          versioned, crosses the HTTP boundary
│   │   └── user-repository.dto.ts         internal, never versioned
│   ├── entities/user.entity.ts
│   └── errors/user.errors.ts
├── repositories/user/
│   ├── adapters/
│   │   ├── user-db.adapter.ts
│   │   └── user-cache.adapter.ts
│   └── user.repository.ts
├── logics/user/
│   ├── user-registration.logic.ts
│   └── user-query.logic.ts
└── controllers/user/v1/user.controller.ts
test/
└── user-logic.ts
```

## Request lifecycle

Nest injects the logic into the controller, and the repository and adapters into the logic. `@Transactional()` wraps
the logic call, so a failed registration rolls back before the client gets the error.

```mermaid
sequenceDiagram
    participant Client
    participant Controller as UserV1Controller
    participant Logic as UserRegistrationLogic
    participant Repository as UserRepository
    participant Database as PostgreSQL

    Client->>Controller: POST /v1/users
    Controller->>Logic: registerUser(input)
    Logic->>Database: begin transaction
    Logic->>Repository: searchUsers(username)
    Repository->>Database: SELECT
    alt username is free
        Logic->>Repository: createUser(command)
        Repository->>Database: INSERT
        Logic->>Database: commit
        Logic-->>Controller: UserOutputDto
        Controller-->>Client: 201
    else username is taken
        Logic->>Database: roll back
        Logic-->>Controller: UserAlreadyExistsError
        Controller-->>Client: 409 from the exception filter
    end
```

## Configuration

`BaseConfig` already has the `POSTGRES`, `REDIS`, `HTTP` and `OTEL` sections. Your class sets the defaults of this
service, and every field can be overridden with a `SECTION__FIELD` environment variable or a `.env` file.

```ts title="src/configs/app.config.ts"
import { BaseConfig, LanguageType } from '@archinest/core';

export class AppConfig extends BaseConfig {
  override APP_NAME = 'user-service';
  override LANGUAGE = LanguageType.En;
}
```

## Entity

An entity is the TypeORM class, as an ArchiPy entity is the SQLAlchemy class. `TypeOrmBaseEntity` gives it a `uuid`
primary key and `createdAt`.

```ts title="src/models/entities/user.entity.ts"
import { Column, Entity } from 'typeorm';
import { TypeOrmBaseEntity } from '@archinest/postgres-typeorm';

@Entity('users')
export class User extends TypeOrmBaseEntity {
  @Column({ type: 'text', unique: true })
  username!: string;

  @Column({ type: 'text', unique: true })
  email!: string;
}
```

## DTOs

There are two groups of DTOs:

| Group | Purpose | Location | Versioned |
| --- | --- | --- | --- |
| Domain | Cross the HTTP boundary, between the client and the logic | `dtos/{domain}/v{n}/` | Yes |
| Repository | Stay inside, between the logic, the repository and the adapters | `dtos/{domain}/` | No |

```ts title="src/models/dtos/user/v1/user-domain.dto.ts"
import { Type } from 'class-transformer';
import { IsEmail, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { BaseDto } from '@archinest/core';

export class UserRegistrationInputDto extends BaseDto {
  @IsString()
  @Length(3, 32)
  username!: string;

  @IsEmail()
  email!: string;
}

export class UserSearchInputDto extends BaseDto {
  @IsOptional()
  @IsString()
  username?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}

export class UserOutputDto extends BaseDto {
  uuid!: string;
  username!: string;
  email!: string;
}

export class UserSearchOutputDto extends BaseDto {
  users!: UserOutputDto[];
}
```

```ts title="src/models/dtos/user/user-repository.dto.ts"
import { BaseDto } from '@archinest/core';

export class CreateUserCommandDto extends BaseDto {
  username!: string;
  email!: string;
}

export class SearchUsersQueryDto extends BaseDto {
  username?: string;
  limit = 20;
}

export class UserResponseDto extends BaseDto {
  uuid!: string;
  username!: string;
  email!: string;
}
```

## Errors

A domain error extends the base error that has the right HTTP status, and sets its own code and messages.

```ts title="src/models/errors/user.errors.ts"
import { AlreadyExistsError, NotFoundError } from '@archinest/core';

export class UserAlreadyExistsError extends AlreadyExistsError {
  static override readonly code = 'USER_ALREADY_EXISTS';
  static override readonly messageEn = 'User already exists';
  static override readonly messageFa = 'کاربر از قبل وجود دارد.';
}

export class UserNotFoundError extends NotFoundError {
  static override readonly code = 'USER_NOT_FOUND';
  static override readonly messageEn = 'User not found';
  static override readonly messageFa = 'کاربر یافت نشد.';
}
```

## Domain adapters

A domain adapter wraps an ArchiNest adapter and holds the queries of one domain. The database adapter depends on
`TypeOrmAdapterPort`, which the real `TypeOrmAdapter` and the in-memory one both implement.

```ts title="src/repositories/user/adapters/user-db.adapter.ts"
import { Injectable } from '@nestjs/common';
import { FilterOperationType } from '@archinest/core';
import { TypeOrmAdapterPort } from '@archinest/postgres-typeorm';
import { UserResponseDto } from '../../../models/dtos/user/user-repository.dto.js';
import type { CreateUserCommandDto, SearchUsersQueryDto } from '../../../models/dtos/user/user-repository.dto.js';
import { User } from '../../../models/entities/user.entity.js';

function toResponse(user: User): UserResponseDto {
  return UserResponseDto.from({ uuid: user.uuid, username: user.username, email: user.email });
}

@Injectable()
export class UserDbAdapter {
  constructor(private readonly db: TypeOrmAdapterPort) {}

  async createUser(command: CreateUserCommandDto): Promise<UserResponseDto> {
    return toResponse(await this.db.create(User, { username: command.username, email: command.email }));
  }

  async getUserByUuid(uuid: string): Promise<UserResponseDto | null> {
    const user = await this.db.getByUuid(User, uuid);
    return user === null ? null : toResponse(user);
  }

  async searchUsers(query: SearchUsersQueryDto): Promise<UserResponseDto[]> {
    const filters =
      query.username === undefined ? [] : [{ field: 'username', operation: FilterOperationType.Equal, value: query.username }];
    const found = await this.db.search(User, { filters, pagination: { page: 1, pageSize: query.limit } });
    return found.items.map(toResponse);
  }
}
```

The cache adapter depends on `RedisPort` and stores a user as JSON for one hour.

```ts title="src/repositories/user/adapters/user-cache.adapter.ts"
import { Injectable } from '@nestjs/common';
import { RedisPort } from '@archinest/redis';
import { UserResponseDto } from '../../../models/dtos/user/user-repository.dto.js';

const USER_TTL_SECONDS = 3600;

@Injectable()
export class UserCacheAdapter {
  constructor(private readonly redis: RedisPort) {}

  async getUser(uuid: string): Promise<UserResponseDto | null> {
    const cached = await this.redis.get(`user:${uuid}`);
    return cached === null ? null : UserResponseDto.from(JSON.parse(cached) as object);
  }

  async setUser(user: UserResponseDto): Promise<void> {
    await this.redis.set(`user:${user.uuid}`, JSON.stringify(user), { ex: USER_TTL_SECONDS });
  }
}
```

## Repository

The repository combines the adapters. A read looks in the cache first and fills it from the database. A search
always goes to the database.

```ts title="src/repositories/user/user.repository.ts"
import { Injectable } from '@nestjs/common';
import type { CreateUserCommandDto, SearchUsersQueryDto, UserResponseDto } from '../../models/dtos/user/user-repository.dto.js';
import { UserCacheAdapter } from './adapters/user-cache.adapter.js';
import { UserDbAdapter } from './adapters/user-db.adapter.js';

@Injectable()
export class UserRepository {
  constructor(
    private readonly db: UserDbAdapter,
    private readonly cache: UserCacheAdapter,
  ) {}

  createUser(command: CreateUserCommandDto): Promise<UserResponseDto> {
    return this.db.createUser(command);
  }

  async getUserByUuid(uuid: string): Promise<UserResponseDto | null> {
    const cached = await this.cache.getUser(uuid);
    if (cached !== null) return cached;
    const user = await this.db.getUserByUuid(uuid);
    if (user !== null) await this.cache.setUser(user);
    return user;
  }

  searchUsers(query: SearchUsersQueryDto): Promise<UserResponseDto[]> {
    return this.db.searchUsers(query);
  }
}
```

## Logic layer

The logic holds the rules and the unit of work. `@Transactional()` runs a method in one transaction.

```ts title="src/logics/user/user-registration.logic.ts"
import { Injectable } from '@nestjs/common';
import { Transactional } from '@archinest/core';
import { CreateUserCommandDto, SearchUsersQueryDto } from '../../models/dtos/user/user-repository.dto.js';
import { UserOutputDto } from '../../models/dtos/user/v1/user-domain.dto.js';
import type { UserRegistrationInputDto } from '../../models/dtos/user/v1/user-domain.dto.js';
import { UserAlreadyExistsError } from '../../models/errors/user.errors.js';
import { UserRepository } from '../../repositories/user/user.repository.js';

@Injectable()
export class UserRegistrationLogic {
  constructor(private readonly users: UserRepository) {}

  @Transactional()
  async registerUser(input: UserRegistrationInputDto): Promise<UserOutputDto> {
    const existing = await this.users.searchUsers(SearchUsersQueryDto.from({ username: input.username, limit: 1 }));
    if (existing.length > 0) throw new UserAlreadyExistsError({ username: input.username });
    const created = await this.users.createUser(CreateUserCommandDto.from({ username: input.username, email: input.email }));
    return UserOutputDto.from({ uuid: created.uuid, username: created.username, email: created.email });
  }
}
```

```ts title="src/logics/user/user-query.logic.ts"
import { Injectable } from '@nestjs/common';
import { SearchUsersQueryDto } from '../../models/dtos/user/user-repository.dto.js';
import type { UserResponseDto } from '../../models/dtos/user/user-repository.dto.js';
import { UserOutputDto, UserSearchOutputDto } from '../../models/dtos/user/v1/user-domain.dto.js';
import type { UserSearchInputDto } from '../../models/dtos/user/v1/user-domain.dto.js';
import { UserNotFoundError } from '../../models/errors/user.errors.js';
import { UserRepository } from '../../repositories/user/user.repository.js';

function toOutput(user: UserResponseDto): UserOutputDto {
  return UserOutputDto.from({ uuid: user.uuid, username: user.username, email: user.email });
}

@Injectable()
export class UserQueryLogic {
  constructor(private readonly users: UserRepository) {}

  async getUser(uuid: string): Promise<UserOutputDto> {
    const user = await this.users.getUserByUuid(uuid);
    if (user === null) throw new UserNotFoundError({ uuid });
    return toOutput(user);
  }

  async searchUsers(input: UserSearchInputDto): Promise<UserSearchOutputDto> {
    const found = await this.users.searchUsers(SearchUsersQueryDto.from({ username: input.username, limit: input.limit }));
    return UserSearchOutputDto.from({ users: found.map(toOutput) });
  }
}
```

Two requests that register the same username at the same moment can both pass the check. The unique column then
stops the second one, which gets 409 with the code `DATABASE_CONSTRAINT_ERROR`.

## Controller

The controller is thin: it validates the request into a domain DTO and calls a logic. The version is in the path
and in the folder name. The exception filter turns the domain errors into responses, so the controller catches
nothing.

```ts title="src/controllers/user/v1/user.controller.ts"
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { UserQueryLogic } from '../../../logics/user/user-query.logic.js';
import { UserRegistrationLogic } from '../../../logics/user/user-registration.logic.js';
import { UserRegistrationInputDto, UserSearchInputDto } from '../../../models/dtos/user/v1/user-domain.dto.js';
import type { UserOutputDto, UserSearchOutputDto } from '../../../models/dtos/user/v1/user-domain.dto.js';

@Controller('v1/users')
export class UserV1Controller {
  constructor(
    private readonly registration: UserRegistrationLogic,
    private readonly query: UserQueryLogic,
  ) {}

  @Post()
  register(@Body() input: UserRegistrationInputDto): Promise<UserOutputDto> {
    return this.registration.registerUser(input);
  }

  @Get(':uuid')
  get(@Param('uuid', ParseUUIDPipe) uuid: string): Promise<UserOutputDto> {
    return this.query.getUser(uuid);
  }

  @Get()
  search(@Query() input: UserSearchInputDto): Promise<UserSearchOutputDto> {
    return this.query.searchUsers(input);
  }
}
```

This example has no authentication. Protect the routes with [Keycloak](../tutorials/adapters/keycloak.md) before you
expose them.

## Modules

A Nest module is the dependency injection container. The domain module lists the classes of the domain and exports
only its logics, so another domain cannot inject the repository.

```ts title="src/configs/containers/user.module.ts"
import { Module } from '@nestjs/common';
import { UserV1Controller } from '../../controllers/user/v1/user.controller.js';
import { UserQueryLogic } from '../../logics/user/user-query.logic.js';
import { UserRegistrationLogic } from '../../logics/user/user-registration.logic.js';
import { UserCacheAdapter } from '../../repositories/user/adapters/user-cache.adapter.js';
import { UserDbAdapter } from '../../repositories/user/adapters/user-db.adapter.js';
import { UserRepository } from '../../repositories/user/user.repository.js';

@Module({
  controllers: [UserV1Controller],
  providers: [UserDbAdapter, UserCacheAdapter, UserRepository, UserRegistrationLogic, UserQueryLogic],
  exports: [UserRegistrationLogic, UserQueryLogic],
})
export class UserModule {}
```

The root module imports the configuration and the infrastructure. Each infrastructure module reads its settings from
the global configuration, so only the entities have to be named.

```ts title="src/app.module.ts"
import { Module } from '@nestjs/common';
import { ConfigModule } from '@archinest/core';
import { HealthModule, ObservabilityModule } from '@archinest/observability';
import { TypeOrmAdapter, TypeOrmModule } from '@archinest/postgres-typeorm';
import { RedisAdapter, RedisModule } from '@archinest/redis';
import { AppConfig } from './configs/app.config.js';
import { UserModule } from './configs/containers/user.module.js';
import { User } from './models/entities/user.entity.js';

@Module({
  imports: [
    ConfigModule.forRoot(AppConfig),
    ObservabilityModule,
    TypeOrmModule.forRoot({ entities: [User] }),
    RedisModule,
    HealthModule.register({ readiness: [TypeOrmAdapter, RedisAdapter] }),
    UserModule,
  ],
})
export class AppModule {}
```

`ObservabilityModule` adds structured logs, a request id on every response, and traces and metrics when `OTEL` is
enabled. `HealthModule` adds `/health/live` and `/health/ready`, and readiness checks the two adapters.

## Entry point

`createHttpApp` reads the configuration and adds validation, the exception filter and the logger. `listen` also
turns on Nest's shutdown hooks, so the database and Redis connections close when the process gets a termination
signal. The first import starts OpenTelemetry, when it is enabled, before any other module loads.

```ts title="src/main.ts"
import '@archinest/observability/register';
import 'reflect-metadata';
import { AppUtils } from '@archinest/core';
import { AppModule } from './app.module.js';

const app = await AppUtils.createHttpApp(AppModule);
await AppUtils.listen(app);
```

Build and start the service:

```bash
npx tsc
node dist/main.js
```

In another terminal, register a user and expect 201. Put the returned `uuid` in the second request. The first read
fills Redis. Repeat the first request to see the 409 response.

```bash
curl -i localhost:3000/v1/users -H 'content-type: application/json' -d '{"username":"ada","email":"ada@example.com"}'
curl -i localhost:3000/v1/users/USER_UUID
curl -i 'localhost:3000/v1/users?username=ada'
curl -i localhost:3000/health/ready
```

```json title="409 Conflict"
{"statusCode":409,"code":"USER_ALREADY_EXISTS","message":"User already exists","details":{"username":"ada"}}
```

Stop the service with Ctrl+C, then run `docker stop user-demo-db user-demo-redis` to discard the two servers.

## Test without infrastructure

`TypeOrmModule.forTesting()` provides an in-memory `TypeOrmAdapterPort` and a `TransactionRunner` that rolls back on
failure. `RedisModule.forTesting()` provides an in-memory Redis. The module, adapters, repository and logics are the
production classes.

```ts title="test/user-logic.ts"
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { BaseError } from '@archinest/core';
import { TypeOrmModule } from '@archinest/postgres-typeorm';
import { RedisMock, RedisModule } from '@archinest/redis';
import { UserModule } from '../src/configs/containers/user.module.js';
import { UserQueryLogic } from '../src/logics/user/user-query.logic.js';
import { UserRegistrationLogic } from '../src/logics/user/user-registration.logic.js';
import { UserRegistrationInputDto } from '../src/models/dtos/user/v1/user-domain.dto.js';

const moduleRef = await Test.createTestingModule({
  imports: [TypeOrmModule.forTesting(), RedisModule.forTesting(), UserModule],
}).compile();
const registration = moduleRef.get(UserRegistrationLogic);
const query = moduleRef.get(UserQueryLogic);
const redis = moduleRef.get(RedisMock);

async function report(label: string, work: () => Promise<unknown>): Promise<void> {
  try {
    await work();
  } catch (error) {
    if (!(error instanceof BaseError)) throw error;
    console.log(`${label}: ${error.httpStatus} ${error.code}`);
  }
}

const input = UserRegistrationInputDto.from({ username: 'ada', email: 'ada@example.com' });
const created = await registration.registerUser(input);
console.log(`registered: ${created.username}`);

const read = await query.getUser(created.uuid);
console.log(`read: ${read.email}, cached keys: ${(await redis.keys('*')).length}`);

await report('second registration', () => registration.registerUser(input));
await report('unknown user', () => query.getUser('0d6f6a26-7c66-4b73-9c3b-6d1f0a8f3a11'));

await moduleRef.close();
```

```text title="Output"
registered: ada
read: ada@example.com, cached keys: 1
second registration: 409 USER_ALREADY_EXISTS
unknown user: 404 USER_NOT_FOUND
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
The starter does both: `npm test` runs these checks with Vitest, and `npm run test:features` runs Gherkin scenarios
against the HTTP API on PostgreSQL and Redis containers. See [BDD Testing](../tutorials/testing_strategy.md).

## See also

- [Operating a User Service](../tutorials/production.md)
- [Concepts](concepts.md) and [Project Structure](project_structure.md)
- [Dependency Injection](../tutorials/dependency_injection.md)
- [PostgreSQL with TypeORM](../tutorials/adapters/postgres_typeorm.md) and [Redis](../tutorials/adapters/redis.md)
- [Error Handling](../tutorials/error_handling.md) and [Health Checks and Shutdown](../tutorials/health_checks.md)
