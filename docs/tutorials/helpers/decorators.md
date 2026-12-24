---
title: Decorator Tutorials
description: Retry, time out, time, cache, deprecate and run methods in a transaction with the decorators of ArchiNest.
---

# Decorator Tutorials

Method decorators add one behaviour to a method of a class, so put them on the methods of your providers. Stacked
decorators wrap from the bottom up: the one written first runs outermost.

The names are ArchiPy's. A TypeScript decorator cannot stand on a function, so the first four have a
[function form](#plain-functions) with the same name in lower case.

## Installation

```bash
npm install @archinest/core @nestjs/common reflect-metadata rxjs
```

## Retry

[`@Retry`](../../api_reference/helpers/decorators.md#core.Retry) calls an async method again when it fails.

| Option | Default | Meaning |
| --- | --- | --- |
| `maxRetries` | 3 | The total number of attempts, including the first |
| `delay` | 1 | Seconds to wait before the next attempt |
| `backoff` | 1 | Factor applied to the delay after each attempt |
| `jitter` | 0 | Random extra wait, as a fraction of the delay |
| `retryOn` | every error | Error classes worth another attempt |
| `ignore` | none | Error classes never retried, even when `retryOn` matches |
| `resourceType` | none | Added to the details of the final error |

An error that is not retried passes through unchanged. When all attempts fail, the method throws
`ResourceExhaustedError` with the last error as `cause`.

```ts
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { ConnectionTimeoutError, ResourceExhaustedError, Retry } from '@archinest/core';

Logger.overrideLogger(false);

class RateClient {
  calls = 0;

  @Retry({ maxRetries: 3, delay: 0.01, backoff: 2, retryOn: [ConnectionTimeoutError] })
  async fetch(failures: number): Promise<string> {
    this.calls += 1;
    if (this.calls <= failures) throw new ConnectionTimeoutError();
    return 'ok';
  }
}

const client = new RateClient();
console.log(await client.fetch(2), client.calls);

try {
  await new RateClient().fetch(5);
} catch (error) {
  console.log(error instanceof ResourceExhaustedError);
}
```

```text title="Output"
ok 3
true
```

Retry only operations that are safe to repeat.

## Timeout

[`@Timeout(seconds)`](../../api_reference/helpers/decorators.md#core.Timeout) rejects with `DeadlineExceededError`
when an async method takes longer.

```ts
import { setTimeout as sleep } from 'node:timers/promises';
import { DeadlineExceededError, Timeout } from '@archinest/core';

class Report {
  @Timeout(0.01)
  async build(): Promise<string> {
    await sleep(100);
    return 'done';
  }
}

try {
  await new Report().build();
} catch (error) {
  if (error instanceof DeadlineExceededError) console.log(error.code, error.details);
}
```

```text title="Output"
DEADLINE_EXCEEDED { timeout: 0.01, operation: 'build' }
```

!!! warning
    The timeout stops the waiting, not the work. The method keeps running, so also give the underlying call its own
    timeout or an `AbortSignal`.

## Timing

[`@Timing()`](../../api_reference/helpers/decorators.md#core.Timing) logs how long a method took, on the `debug`
level of the Nest logger with the context `timing`. It does nothing when debug logs are off.

```ts
import { Timing } from '@archinest/core';

class Pricing {
  @Timing()
  total(values: number[]): number {
    return values.reduce((sum, value) => sum + value, 0);
  }
}

console.log(new Pricing().total([1, 2, 3]));
```

```text title="Output"
… DEBUG [timing] total took … seconds to execute.…
6
```

## TTL cache

[`@TtlCache`](../../api_reference/helpers/decorators.md#core.TtlCache) keeps results in memory of the process.

| Option | Default | Meaning |
| --- | --- | --- |
| `ttlSeconds` | 300 | A number, or a function that is read once when the class is defined |
| `maxSize` | 100 | Entries kept; the least recently used one is dropped first |
| `perInstance` | `false` | Give each instance its own cache |
| `copyResults` | `false` | Return a `structuredClone` so that callers cannot change the cached value |

The key is built from the type and the content of the arguments: `1` and `'1'` are two entries, and two equal DTOs are one.
An instance of any other class counts by identity. Calls with a function, a symbol or a circular object are not cached.
Errors are not cached. For an async method the resolved value is cached, and calls made while the first one is still pending run
the method again.

```ts
import { TtlCache, clearTtlCache, ttlCacheSize } from '@archinest/core';

class Catalog {
  loads = 0;

  @TtlCache({ ttlSeconds: 60 })
  async title(id: number): Promise<string> {
    this.loads += 1;
    return `product ${id}`;
  }
}

const catalog = new Catalog();
await catalog.title(1);
console.log(await catalog.title(1), catalog.loads, ttlCacheSize(catalog, 'title'));

clearTtlCache(catalog, 'title');
await catalog.title(1);
console.log(catalog.loads);
```

```text title="Output"
product 1 1 1
2
```

!!! warning "The cache is shared by all instances"
    Without `perInstance: true`, two instances with different settings see each other's results, because the instance
    is not part of the key.

For a cache that several processes share, see [Caching](../cache.md).

## Plain functions

`retry`, `timeout`, `timing` and `ttlCache` wrap a function and return one with the same parameters. A cached function also
has `clearCache()` and `cacheSize`.

```ts
import { retry, timeout, ttlCache } from '@archinest/core';

let loads = 0;

const loadRate = async (currency: string): Promise<string> => {
  loads += 1;
  return `${currency} 1.08`;
};

const rate = ttlCache(retry(timeout(loadRate, 2), { maxRetries: 3 }), { ttlSeconds: 60 });

await rate('EUR');
console.log(await rate('EUR'), loads, rate.cacheSize);
rate.clearCache();
await rate('EUR');
console.log(loads);
```

```text title="Output"
EUR 1.08 1 1
2
```

## Singleton

`@Singleton()` is a class decorator that returns one instance for every `new`. See [Singleton](singleton.md).

## Deprecation

| Decorator | Effect |
| --- | --- |
| `@MethodDeprecationWarning(message?)` | Emits a `DeprecationWarning` on each call, then runs the method |
| `@MethodDeprecationError({ operation?, lang? })` | Throws `DeprecationError` instead of running the method |
| `@ClassDeprecationWarning(message?)` | Emits a warning on each construction |
| `@ClassDeprecationError({ operation?, lang? })` | Throws on construction |

`lang` sets the language of the error message. It defaults to English for methods and to Persian for classes.

```ts
import { DeprecationError, MethodDeprecationError, MethodDeprecationWarning } from '@archinest/core';

class Orders {
  @MethodDeprecationWarning('list() is replaced by search()')
  list(): string[] {
    return [];
  }

  @MethodDeprecationError({ operation: 'orders.export' })
  export(): void {}
}

process.on('warning', (warning) => console.log(warning.name, warning.message));
new Orders().list();

try {
  new Orders().export();
} catch (error) {
  if (error instanceof DeprecationError) console.log(error.code, error.details);
}
```

```text title="Output"
DEPRECATED_FEATURE { deprecatedFeature: 'orders.export' }
DeprecationWarning list() is replaced by search()
```

## Transactions { #transactions }

`@Transactional()` runs a method in one transaction: it commits when the method returns and rolls back when it
throws. Every repository that uses the adapter inside the method joins that transaction without passing it around.
Put it on logic methods, not on repositories or controllers.

The runner comes from the database module, for example `PostgresModule`, `TypeOrmModule`, `SQLiteModule`,
`MySQLModule` or `StarRocksModule`. Without one, the decorated method throws an `InternalError` that names the module to
import.

`PostgresTransactional()`, `MySQLTransactional()`, `SQLiteTransactional()` and `StarRocksTransactional()` say which
database a method uses. Each is `@Transactional` with the database name, so logic classes still import no ORM.

The following application records audit entries in SQLite.

```ts
import 'reflect-metadata';
import { Injectable, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Column, Entity } from 'typeorm';
import { Transactional } from '@archinest/core';
import { SQLiteBaseEntity, SQLiteModule, TypeOrmAdapterPort } from '@archinest/sqlite';

@Entity('audit_entries')
class AuditEntry extends SQLiteBaseEntity {
  @Column({ type: 'varchar' })
  action!: string;
}

@Injectable()
class AuditLogic {
  constructor(private readonly database: TypeOrmAdapterPort) {}

  @Transactional()
  async record(action: string, fail = false): Promise<void> {
    await this.database.create(Object.assign(new AuditEntry(), { action }));
    if (fail) throw new Error('rejected');
  }

  @Transactional({ propagation: 'nested' })
  async tryNotify(): Promise<void> {
    await this.record('notified');
    throw new Error('mail server down');
  }

  @Transactional()
  async ship(): Promise<void> {
    await this.record('shipped');
    await this.tryNotify().catch(() => undefined);
  }

  async actions(): Promise<string[]> {
    const { items } = await this.database.search(AuditEntry);
    return items.map((entry) => entry.action);
  }
}

@Module({ imports: [SQLiteModule.forTesting({ entities: [AuditEntry] })], providers: [AuditLogic] })
class AuditModule {}

const app = await NestFactory.createApplicationContext(AuditModule, { logger: false });
const audit = app.get(AuditLogic);

await audit.record('created');
await audit.record('deleted', true).catch(() => undefined);
await audit.ship();
console.log((await audit.actions()).sort());
await app.close();
```

```text title="Output"
[ 'created', 'shipped' ]
```

The failed `record` left nothing behind. `tryNotify` ran in a savepoint, so its failure undid only its own writes
and `ship` still committed.

### Failures in nested calls

A nested call joins the open transaction. When it throws, the whole transaction is marked rollback-only: even if the
outer method catches the error and returns normally, the outer call rolls back and throws that first error. This is
ArchiPy's behaviour.

To keep the outer work after a failure, run the nested call in a savepoint with `savepoint: true`, or
`propagation: 'nested'`.

```ts
import { Injectable } from '@nestjs/common';
import { PostgresTransactional } from '@archinest/core';

@Injectable()
export class SignUpLogic {
  @PostgresTransactional({ savepoint: true })
  async sendWelcome(): Promise<void> {
    throw new Error('mail server down');
  }

  @PostgresTransactional()
  async register(): Promise<void> {
    await this.sendWelcome().catch(() => undefined);
  }
}
```

### Propagation

The `propagation` option says what happens when a unit of work is, or is not, already open.

| Value | With an open transaction | Without one |
| --- | --- | --- |
| `required` (default) | Joins it | Starts one |
| `requires-new` | Starts a separate one | Starts one |
| `nested` | Creates a savepoint | Starts one |
| `supports` | Joins it | Runs without a transaction |
| `mandatory` | Joins it | Fails |
| `never` | Fails | Runs without a transaction |
| `not-supported` | Runs outside it | Runs without a transaction |

`requires-new` needs a second connection from the pool. SQLite has one connection, so there it runs in a savepoint of
the open transaction. StarRocks has no savepoints, so `nested` and `savepoint: true` fail there. The in-memory adapter
for tests does not isolate or roll back every mode as a database does.

### Named databases

A module without a `name` is the default database. It serves `@Transactional()` and the decorator of its database, so
with one database both work. Register a second database with a `name`, and pass the same name to `@Transactional`. The
adapter of a named database is injected by its token. When the second database is of another kind, name it after the
kind (`name: 'mysql'`) and `MySQLTransactional()` uses it.

```ts
import { Inject, Injectable } from '@nestjs/common';
import { TypeOrmModule, TypeOrmAdapter, getTypeOrmAdapterToken } from '@archinest/postgres-typeorm';
import { Transactional, PostgresConfigSection } from '@archinest/core';

export const databases = [
  TypeOrmModule.forRoot({ config: new PostgresConfigSection() }),
  TypeOrmModule.forRoot({ name: 'reports', config: new PostgresConfigSection() }),
];

@Injectable()
export class ReportLogic {
  constructor(@Inject(getTypeOrmAdapterToken('reports')) private readonly reports: TypeOrmAdapter) {}

  @Transactional('reports', { propagation: 'requires-new' })
  async publish(action: string): Promise<void> {
    await this.reports.create(Object.assign(new AuditEntry(), { action }));
  }
}
```

A transaction covers one database. An `@Transactional()` method that calls an `@Transactional('reports')` method does not commit
both together.

### Isolation

PostgreSQL transactions run at `POSTGRES__ISOLATION_LEVEL`, by default `REPEATABLE READ`. A transaction can ask for
another level with the `isolationLevel` option. A joined call keeps the level of the outer transaction, and asking for a
different level inside an open transaction raises `DatabaseTransactionError`.

| Database | Setting | Default |
| --- | --- | --- |
| PostgreSQL | `POSTGRES__ISOLATION_LEVEL` | `REPEATABLE READ` |
| MySQL | `MYSQL__ISOLATION_LEVEL` | `REPEATABLE READ` |
| StarRocks | `STARROCKS__ISOLATION_LEVEL` | `READ COMMITTED`, the only value |
| SQLite | `SQLITE__ISOLATION_LEVEL` | The driver's |

```ts
import { Injectable } from '@nestjs/common';
import { Transactional } from '@archinest/core';

@Injectable()
export class TransferLogic {
  @Transactional({ isolationLevel: 'SERIALIZABLE' })
  async transfer(): Promise<void> {}
}
```

With `SERIALIZABLE`, retry serialization failures as shown in [Error handling](../error_handling.md).

## Testing

A decorated class works outside Nest, except for `@Transactional`, which needs a runner from a module. Test it with
`forTesting()` of the database module.

## See also

- [Decorator reference](../../api_reference/helpers/decorators.md)
- [Singleton](singleton.md)
- [Interceptors](interceptors.md)
- [Error handling](../error_handling.md)
