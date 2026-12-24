<!-- Generated from docs/tutorials/adapters/sqlite.md by "npm run docs:readmes". Edit that page instead. -->

# @archinest/sqlite

`@archinest/sqlite` runs the TypeORM adapter on Node's built-in `node:sqlite`, so there is no native module to build
and no server to start. It suits local development, tools and tests. The adapter methods, `@Transactional()`, search and
error mapping are the ones described in [PostgreSQL with TypeORM](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/postgres_typeorm/).

[Documentation](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/sqlite/) · [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/sqlite/) · [Changelog](https://syntaxarc.github.io/ArchiNest/community/changelog/) · [Issues](https://github.com/SyntaxArc/ArchiNest/issues)

Part of [ArchiNest](https://github.com/SyntaxArc/ArchiNest), a NestJS port of [ArchiPy](https://github.com/SyntaxArc/ArchiPy). Needs Node 22 or later and NestJS 12. The package is an ES module.

## Installation

```bash
npm install @archinest/core @archinest/sqlite typeorm @nestjs/common @nestjs/core reflect-metadata rxjs
```

Node 22 or later is required.

## Configuration

`BaseConfig` has a `SQLITE` section. Its environment variables are named `SQLITE__FIELD`.

```bash
SQLITE__DATABASE=./app.db
SQLITE__FOREIGN_KEYS=true
SQLITE__TIMEOUT=5
```

| Field | Default | Meaning |
| --- | --- | --- |
| `DATABASE` | `:memory:` | A file path or `:memory:` |
| `TIMEOUT` | `5` | Seconds to wait for a locked database |
| `FOREIGN_KEYS` | `false` | Enforce foreign keys |
| `ISOLATION_LEVEL` | empty | `READ UNCOMMITTED` or `SERIALIZABLE` |
| `ECHO` | `false` | Query logging |
| `SYNCHRONIZE`, `MIGRATIONS_RUN` | `false` | Schema sync and migrations at startup |
| `MIGRATIONS_TABLE` | `migrations` | Migrations table |
| `COUNT_THRESHOLD`, `COUNT_CACHE__*` | | See [Search Totals](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/search_totals/) |

`POOL` fields have no effect: SQLite has one connection.

> **Note**
>
> The default database lives in memory and is lost when the application stops. Set `DATABASE` to keep data.

## Module wiring

Entities extend `SQLiteBaseEntity`, `SQLiteUpdatableEntity` or `SQLiteDeletableEntity`. They add `uuid` and the
timestamp columns with types SQLite supports.

`src/models/entities/user.entity.ts`

```ts
import 'reflect-metadata';
import { Column, Entity } from 'typeorm';
import { SQLiteDeletableEntity } from '@archinest/sqlite';

@Entity('users')
export class User extends SQLiteDeletableEntity {
  @Column({ type: 'varchar', unique: true })
  username!: string;

  @Column({ type: 'varchar' })
  email!: string;
}
```

`src/app.module.ts`

```ts
import { Module } from '@nestjs/common';
import { BaseConfig, ConfigModule } from '@archinest/core';
import { SQLiteModule } from '@archinest/sqlite';
import { User } from './models/entities/user.entity.js';

export class AppConfig extends BaseConfig {}

@Module({
  imports: [ConfigModule.forRoot(AppConfig), SQLiteModule.forRoot({ entities: [User] })],
})
export class AppModule {}
```

A plain `imports: [SQLiteModule]` opens the database of the `SQLITE` section with no entities. `config` overrides the
global section, and `forRootAsync({ inject, useFactory })` takes options from a provider. The module is global and
exports `TypeOrmAdapter`, `TypeOrmAdapterPort` and `TransactionRunner`.

## Usage

### Commit and roll back

The repository owns the queries and the logic owns the transaction. `@Transactional()` commits when the method returns and
rolls back when it throws. A duplicate `username` raises `DatabaseConstraintError`, and the first insert of the same
method is rolled back with it.

`src/logics/user.logic.ts`

```ts
import { Injectable } from '@nestjs/common';
import { Transactional } from '@archinest/core';
import { TypeOrmAdapterPort } from '@archinest/sqlite';
import { User } from '../models/entities/user.entity.js';

@Injectable()
export class UserRepository {
  constructor(private readonly database: TypeOrmAdapterPort) {}

  create(username: string, email: string): Promise<User> {
    return this.database.create(Object.assign(new User(), { username, email }));
  }

  async count(): Promise<number> {
    return (await this.database.search(User)).totalCount;
  }
}

@Injectable()
export class UserLogic {
  constructor(private readonly users: UserRepository) {}

  @Transactional()
  async register(...usernames: string[]): Promise<void> {
    for (const username of usernames) {
      await this.users.create(username, `${username}@example.com`);
    }
  }

  count(): Promise<number> {
    return this.users.count();
  }
}
```

`forTesting` opens a real in-memory database, creates the schema and turns foreign keys on. The program below runs as
it is.

`src/demo.ts`

```ts
import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DatabaseConstraintError } from '@archinest/core';
import { SQLiteModule } from '@archinest/sqlite';
import { UserLogic, UserRepository } from './logics/user.logic.js';
import { User } from './models/entities/user.entity.js';

@Module({
  imports: [SQLiteModule.forTesting({ entities: [User] })],
  providers: [UserLogic, UserRepository],
})
class DemoModule {}

const app = await NestFactory.createApplicationContext(DemoModule, { logger: false });
const logic = app.get(UserLogic);

await logic.register('alice');
console.log('committed:', await logic.count());

try {
  await logic.register('bob', 'alice');
} catch (error) {
  if (!(error instanceof DatabaseConstraintError)) throw error;
  console.log('rejected:', error.code);
}
console.log('after rollback:', await logic.count());

await app.close();
```

Output:

```text
committed: 1
rejected: DATABASE_CONSTRAINT_ERROR
after rollback: 1
```

### A database file

Point `DATABASE` at a file to keep the data. With `SYNCHRONIZE` on, the tables are created on the first start. For
data you want to keep across schema changes, leave it off and use [migrations](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/postgres_typeorm/#migrations).

```bash
SQLITE__DATABASE=./app.db
SQLITE__SYNCHRONIZE=true
```

### Differences from PostgreSQL

- `Like`, `Contains`, `StartsWith` and `EndsWith` follow SQLite's `LIKE`, which ignores the case of ASCII letters.
- Search totals are always exact.
- SQLite has one connection. Top-level transactions run one at a time, and queries outside a transaction wait for it to
  end, so concurrent requests never share a transaction. A wait longer than `TIMEOUT` raises `DatabaseDeadlockError`.
- A `requires-new` call inside a transaction runs in a savepoint of that transaction.
- Inside a transaction, use the adapter or the data source. A query runner you create yourself before the transaction
  waits for it.
- No OpenTelemetry spans are emitted, because there is no instrumentation for `node:sqlite`.

## Error handling

Adapter methods map SQLite failures to the errors in `@archinest/core`.

| Cause | Error |
| --- | --- |
| Unique, primary key or foreign key violation | `DatabaseConstraintError` |
| Not null or check violation | `DatabaseIntegrityError` |
| Database is busy or locked | `DatabaseDeadlockError` |
| The file cannot be opened at startup | `DatabaseConnectionError` |
| Anything else from the driver | `DatabaseQueryError` |

## Testing

Use `SQLiteModule.forTesting({ entities })`, as the program above does. It runs real SQL, so constraints, joins and
rollback behave as in the application. For tests that need no SQL engine, see the in-memory adapter in
[PostgreSQL with TypeORM](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/postgres_typeorm/#testing).

## See also

- [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/sqlite/)
- [PostgreSQL with TypeORM](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/postgres_typeorm/)
- [Search Totals](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/search_totals/)
- [Transactions](https://syntaxarc.github.io/ArchiNest/tutorials/helpers/decorators/#transactions)

## License

[MIT](https://github.com/SyntaxArc/ArchiNest/blob/master/LICENSE)
