---
title: Quickstart
description: Build a small NestJS service with typed configuration, a SQLite repository, a unit of work and localised errors.
---

# Quickstart

This guide builds an HTTP service that registers users in SQLite. It has the same layers as a large ArchiNest
application, and it needs no database server: SQLite is part of Node.

!!! warning "Before version 0.2.0 is on npm"
    These pages describe 0.2.0, which is not on npm yet. `npm install` gives 0.1.0, where the configuration and the
    modules are set up differently; see [Upgrading from 0.1.0](../community/changelog/0/0.2.0.md#upgrading-from-010).

## Prerequisites

- Node.js 22 or later
- npm

## Step 1: Create the project

```bash
mkdir my-service && cd my-service
npm init -y
npm pkg set type=module
npm install @archinest/core @archinest/sqlite typeorm @nestjs/common @nestjs/core @nestjs/platform-express class-validator class-transformer reflect-metadata rxjs
npm install --save-dev typescript@6.0.3 @types/node
```

ArchiNest packages are ES modules, and this project is one too. Decorators and their metadata have to be on:

```json title="tsconfig.json"
{
  "compilerOptions": {
    "target": "ES2023",
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "types": ["node"],
    "strict": true,
    "skipLibCheck": true,
    "experimentalDecorators": true,
    "emitDecoratorMetadata": true,
    "rootDir": "src",
    "outDir": "dist"
  },
  "include": ["src"]
}
```

## Step 2: Define the configuration

A configuration class extends `BaseConfig`, which has a section for every integration. Your class sets the defaults of the
service. Environment variables named `SECTION__FIELD` and a `.env` file are applied after them, so they win.

```ts title="src/configs/app.config.ts"
import { BaseConfig, LanguageType } from '@archinest/core';

export class AppConfig extends BaseConfig {
  override APP_NAME = 'my-service';
  override LANGUAGE = LanguageType.En;

  constructor() {
    super();
    this.SQLITE.DATABASE = 'my-service.db';
    this.SQLITE.SYNCHRONIZE = true;
  }
}
```

`LANGUAGE` is the language of error messages, which is Persian unless you change it.

!!! warning
    `SYNCHRONIZE` creates the tables at startup. It suits a first run. Use migrations for data you want to keep.

## Step 3: Describe the data

The entity gets `uuid`, `createdAt` and `updatedAt` from its base class.

```ts title="src/models/entities/user.entity.ts"
import { Column, Entity } from 'typeorm';
import { SQLiteUpdatableEntity } from '@archinest/sqlite';

@Entity('users')
export class User extends SQLiteUpdatableEntity {
  @Column({ type: 'varchar', unique: true })
  email!: string;
}
```

!!! note
    TypeORM decorators are the shortest way to describe a table. The
    [architecture lint preset](../tutorials/architecture_linting.md) allows only type imports from TypeORM in `models/`,
    so a service that uses it describes tables with an `EntitySchema`, as in the
    [Complete Example](complete_user_example.md#entity).

The DTOs describe what goes over HTTP.

```ts title="src/models/dtos/user.dto.ts"
import { IsEmail } from 'class-validator';
import { BaseDto } from '@archinest/core';

export class CreateUserInputDto extends BaseDto {
  @IsEmail()
  email!: string;
}

export class UserOutputDto extends BaseDto {
  uuid!: string;
  email!: string;
}
```

A domain error has a stable code and a message in each language. Its base class decides the HTTP status, here 409.

```ts title="src/models/errors/user.errors.ts"
import { AlreadyExistsError } from '@archinest/core';

export class UserAlreadyExistsError extends AlreadyExistsError {
  static override readonly code = 'USER_ALREADY_EXISTS';
  static override readonly messageEn = 'User already exists';
  static override readonly messageFa = 'کاربر از قبل وجود دارد.';
}
```

## Step 4: Store and register users

The repository is the only class that knows about the database.

```ts title="src/repositories/user/user.repository.ts"
import { Injectable } from '@nestjs/common';
import { FilterOperationType } from '@archinest/core';
import { TypeOrmAdapterPort } from '@archinest/sqlite';
import { User } from '../../models/entities/user.entity.js';

@Injectable()
export class UserRepository {
  constructor(private readonly database: TypeOrmAdapterPort) {}

  async existsByEmail(email: string): Promise<boolean> {
    const { items } = await this.database.search(User, {
      filters: [{ field: 'email', operation: FilterOperationType.Equal, value: email }],
    });
    return items.length > 0;
  }

  create(email: string): Promise<User> {
    return this.database.create(Object.assign(new User(), { email }));
  }
}
```

The logic holds the business rule. `@Transactional()` runs the method in one transaction, so a failure rolls back everything
it wrote.

```ts title="src/logics/user/user.logic.ts"
import { Injectable } from '@nestjs/common';
import { Transactional } from '@archinest/core';
import { CreateUserInputDto, UserOutputDto } from '../../models/dtos/user.dto.js';
import { UserAlreadyExistsError } from '../../models/errors/user.errors.js';
import { UserRepository } from '../../repositories/user/user.repository.js';

@Injectable()
export class UserLogic {
  constructor(private readonly users: UserRepository) {}

  @Transactional()
  async register({ email }: CreateUserInputDto): Promise<UserOutputDto> {
    if (await this.users.existsByEmail(email)) throw new UserAlreadyExistsError({ email });
    const user = await this.users.create(email);
    return UserOutputDto.from({ uuid: user.uuid, email: user.email });
  }
}
```

## Step 5: Expose it over HTTP

```ts title="src/controllers/user/user.controller.ts"
import { Body, Controller, Post } from '@nestjs/common';
import { UserLogic } from '../../logics/user/user.logic.js';
import { CreateUserInputDto, UserOutputDto } from '../../models/dtos/user.dto.js';

@Controller('users')
export class UserController {
  constructor(private readonly users: UserLogic) {}

  @Post()
  register(@Body() input: CreateUserInputDto): Promise<UserOutputDto> {
    return this.users.register(input);
  }
}
```

The module wires the layers together. `ConfigModule.forRoot(AppConfig)` reads and validates the configuration once and makes
it global. A bad value stops the service at startup with one error that lists all problems. `SQLiteModule` takes its settings
from there and needs only the entities.

```ts title="src/app.module.ts"
import { Module } from '@nestjs/common';
import { ConfigModule } from '@archinest/core';
import { SQLiteModule } from '@archinest/sqlite';
import { AppConfig } from './configs/app.config.js';
import { UserController } from './controllers/user/user.controller.js';
import { UserLogic } from './logics/user/user.logic.js';
import { User } from './models/entities/user.entity.js';
import { UserRepository } from './repositories/user/user.repository.js';

@Module({
  imports: [ConfigModule.forRoot(AppConfig), SQLiteModule.forRoot({ entities: [User] })],
  controllers: [UserController],
  providers: [UserLogic, UserRepository],
})
export class AppModule {}
```

`AppUtils.createHttpApp` creates the Nest application from the `HTTP` section: validation, body limits, CORS and the
exception filter that turns domain errors into responses.

```ts title="src/main.ts"
import 'reflect-metadata';
import { AppUtils } from '@archinest/core';
import { AppModule } from './app.module.js';

const app = await AppUtils.createHttpApp(AppModule);
await AppUtils.listen(app);
```

## Step 6: Run it

```bash
npx tsc
node dist/main.js
```

Register a user from another terminal:

```bash
curl -X POST localhost:3000/users -H 'content-type: application/json' -d '{"email":"ada@example.com"}'
```

```json title="201 Created"
{"uuid":"…","email":"ada@example.com"}
```

Send the same request again. The rule in the logic answers with its own code and status 409:

```json title="409 Conflict"
{"statusCode":409,"code":"USER_ALREADY_EXISTS","message":"User already exists","details":{"email":"ada@example.com"}}
```

Start the service with `LANGUAGE=FA` and the message is in Persian. The code stays the same. `HTTP__SERVE_PORT`
changes the port in the same way.

## What's next

- [Concepts](concepts.md) explains the layers and which one may import which
- [Project Structure](project_structure.md) shows the folders of a full service
- [Complete Example](complete_user_example.md) adds PostgreSQL, a Redis cache and tests to this service
- [Configuration](../tutorials/config_management.md) covers environment variables, validation and secrets
- [Tutorials](../tutorials/index.md) has a guide for every integration
