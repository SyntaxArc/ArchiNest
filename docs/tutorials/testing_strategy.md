---
title: BDD Testing
description: Test ArchiNest applications with Gherkin features and testcontainers, and with Vitest and the in-memory mocks.
---

# BDD Testing

The layers of an ArchiNest application can be tested one at a time. Logic receives its repositories through
injection, and adapters have in-memory replacements, so a rule can run without a server.

## Overview

| Level | Tool | Scope | Needs Docker |
| --- | --- | --- | --- |
| Acceptance | Cucumber and testcontainers | Behaviour against real services | Yes |
| Unit | Vitest and mocks | Rules of one logic, repository or adapter | No |

Prefer real services for anything that depends on how they behave: SQL, constraints, transactions, scripts and
timeouts. A mock can differ from the server without any test noticing, so keep at least one container-backed scenario
for each adapter you rely on.

## Acceptance tests with testcontainers

### Installation

```bash
npm install @archinest/core @archinest/redis ioredis @nestjs/common @nestjs/core reflect-metadata rxjs
npm install --save-dev @cucumber/cucumber testcontainers typescript@6.0.3 @types/node
```

### Layout

```text
src/repositories/session/adapters/session-redis.adapter.ts
features/
├── user_session.feature
├── environment.ts          hooks that start and stop containers
├── scenario_context.ts     state of one scenario
└── steps/
    └── session_steps.ts
cucumber.js
```

The adapter under test depends on the Redis port only.

```ts title="src/repositories/session/adapters/session-redis.adapter.ts"
import { Injectable } from '@nestjs/common';
import { NotFoundError } from '@archinest/core';
import { RedisPort } from '@archinest/redis';

@Injectable()
export class SessionRedisAdapter {
  constructor(private readonly redis: RedisPort) {}

  async getSession(id: string): Promise<string> {
    const value = await this.redis.strings.get(`session:${id}`);
    if (value === null) throw new NotFoundError({ session: id });
    return value;
  }
}
```

### Scenario context

Cucumber creates one World for each scenario. It holds what the steps share and the cleanup they register.

```ts title="features/scenario_context.ts"
import { World, setWorldConstructor } from '@cucumber/cucumber';
import type { IWorldOptions } from '@cucumber/cucumber';
import type { RedisAdapter } from '@archinest/redis';

export class ScenarioContext extends World {
  redis: RedisAdapter | undefined;
  result: string | undefined;
  error: unknown;
  private readonly cleanups: (() => Promise<unknown>)[] = [];

  constructor(options: IWorldOptions) {
    super(options);
  }

  onCleanup(cleanup: () => Promise<unknown>): void {
    this.cleanups.push(cleanup);
  }

  async cleanup(): Promise<void> {
    for (const cleanup of this.cleanups.splice(0).reverse()) await cleanup();
  }
}

setWorldConstructor(ScenarioContext);
```

### Hooks

A `@needs-redis` tag starts the container before the first scenario that carries it, and the process keeps it until
the end.

```ts title="features/environment.ts"
import { After, AfterAll, Before } from '@cucumber/cucumber';
import { GenericContainer } from 'testcontainers';
import type { StartedTestContainer } from 'testcontainers';
import { ScenarioContext } from './scenario_context.js';

export let redisContainer: StartedTestContainer | undefined;

Before({ tags: '@needs-redis', timeout: 300_000 }, async () => {
  redisContainer ??= await new GenericContainer('redis:8-alpine').withExposedPorts(6379).start();
});

After(async function (this: ScenarioContext) {
  await this.cleanup();
});

AfterAll(async () => {
  await redisContainer?.stop();
});
```

### Feature and steps

```gherkin
# features/user_session.feature
@needs-redis
Feature: User sessions

  Scenario: Read an existing session
    Given a Redis adapter
    And session "xyz" holds "user:7"
    When I read session "xyz"
    Then the result is "user:7"

  Scenario: A missing session is an error
    Given a Redis adapter
    When I read session "unknown"
    Then the error code is "NOT_FOUND"
```

```ts title="features/steps/session_steps.ts"
import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { BaseError, RedisConfigSection } from '@archinest/core';
import { RedisAdapter } from '@archinest/redis';
import { SessionRedisAdapter } from '../../src/repositories/session/adapters/session-redis.adapter.js';
import { redisContainer } from '../environment.js';
import type { ScenarioContext } from '../scenario_context.js';

Given('a Redis adapter', async function (this: ScenarioContext) {
  assert.ok(redisContainer);
  const config = new RedisConfigSection();
  config.MASTER_HOST = redisContainer.getHost();
  config.PORT = redisContainer.getMappedPort(6379);
  const redis = new RedisAdapter(config);
  await redis.connect();
  this.redis = redis;
  this.onCleanup(async () => {
    await redis.flushDb();
    await redis.close();
  });
});

Given('session {string} holds {string}', async function (this: ScenarioContext, id: string, value: string) {
  await this.redis?.strings.set(`session:${id}`, value);
});

When('I read session {string}', async function (this: ScenarioContext, id: string) {
  assert.ok(this.redis);
  try {
    this.result = await new SessionRedisAdapter(this.redis).getSession(id);
  } catch (error) {
    this.error = error;
  }
});

Then('the result is {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(this.result, expected);
});

Then('the error code is {string}', function (this: ScenarioContext, code: string) {
  assert.ok(this.error instanceof BaseError);
  assert.equal(this.error.code, code);
});
```

### Running

Compile with `tsc`, which writes the decorator metadata that Nest injection needs, then run Cucumber on the output.
Add `features` to `include` in `tsconfig.json` and set `rootDir` to `.`.

```js
// cucumber.js
export default {
  paths: ['features/**/*.feature'],
  import: ['dist/features/**/*.js'],
};
```

```bash
npx tsc && npx cucumber-js
npx cucumber-js --tags "not @needs-redis"
npx cucumber-js features/user_session.feature:5
```

## Unit tests with Vitest and mocks

```bash
npm install --save-dev vitest unplugin-swc @swc/core @nestjs/testing
```

Vitest does not emit decorator metadata by itself. The SWC plugin does.

```ts title="vitest.config.ts"
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    swc.vite({
      jsc: {
        target: 'es2023',
        parser: { syntax: 'typescript', decorators: true },
        transform: { legacyDecorator: true, decoratorMetadata: true },
      },
      module: { type: 'es6' },
    }),
  ],
});
```

`RedisModule.forTesting()` registers a `RedisMock` behind `RedisPort`. The mock keeps data in memory and has its own
clock, so expiry needs no waiting.

```ts title="test/session.spec.ts"
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { RedisMock, RedisModule } from '@archinest/redis';
import { SessionRedisAdapter } from '../src/repositories/session/adapters/session-redis.adapter.js';

describe('SessionRedisAdapter', () => {
  it('forgets a session after its TTL', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [RedisModule.forTesting()],
      providers: [SessionRedisAdapter],
    }).compile();
    const redis = moduleRef.get(RedisMock);
    await redis.strings.set('session:xyz', 'user:7', { ex: 60 });

    redis.advanceTime(61_000);

    await expect(moduleRef.get(SessionRedisAdapter).getSession('xyz')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
```

A mock also works without a test runner, which is useful to try a behaviour:

```ts
import { RedisMock } from '@archinest/redis';

const mock = new RedisMock();
await mock.strings.set('greeting', 'hello', { ex: 10 });
console.log(await mock.strings.get('greeting'));
mock.advanceTime(10_000);
console.log(await mock.strings.get('greeting'));
```

```text title="Output"
hello
null
```

### Replacements by package

| Package | Replacement |
| --- | --- |
| `redis` | `RedisModule.forTesting()`, `RedisMock` |
| `postgres-typeorm` | `TypeOrmModule.forTesting()`, `TypeOrmModule.forTesting('reporting')` for a named database |
| `postgres-prisma` | `PostgresModule.forRoot({ client })` with a client object of your own |
| `keycloak` | `KeycloakModule.forTesting()`, `KeycloakMock` |
| `sqlite`, `mysql`, `starrocks` | `SQLiteModule.forTesting()` and the same for the others |
| `kafka`, `minio`, `email`, `elasticsearch`, `scylladb`, `temporal`, `vault`, payment gateways | `forTesting()` on the module, see its tutorial |
| `observability` | `InMemoryTelemetry` from `@archinest/observability/testing` |

For an application port of your own, supply an object with `overrideProvider`, as in
[Dependency Injection](dependency_injection.md#overriding-providers-in-tests). The
[Complete Example](../getting-started/complete_user_example.md#test-without-infrastructure) runs a whole domain on
mocks, including transaction rollback.

The lint preset checks specs like any other source file, so a test that imports `@archinest/redis` as a value belongs
outside `src/`, or beside an adapter.

## How this repository tests itself

The ArchiNest repository has two layers of tests:

- Vitest specs beside the sources and under `packages/*/test`. `npm test` runs the unit project and
  `npm run test:integration` the tests that need a server.
- Gherkin features in `features/`, run by Cucumber. They mirror ArchiPy's features, and step definitions live in
  `features/steps/`. `features/test_containers.ts` starts the containers that `@needs-*` tags ask for, with images
  pinned in `.env.test`.

```bash
npm run build
npm run test:features
npm run test:features -- features/redis_adapter.feature --jobs 2
```

The runner starts one Cucumber process per feature file, so features share no state.
[`features/README.md`](https://github.com/SyntaxArc/ArchiNest/blob/master/features/README.md) lists its options, the
tags and the groups that CI runs.

## See also

- [Dependency Injection](dependency_injection.md)
- [Redis](adapters/redis.md)
- [Error Handling](error_handling.md)
