<!-- Generated from docs/tutorials/adapters/mysql.md by "npm run docs:readmes". Edit that page instead. -->

# @archinest/mysql

`@archinest/mysql` runs the TypeORM adapter on MySQL with the `mysql2` driver. The adapter methods, `@Transactional()`,
search and error mapping are the ones described in [PostgreSQL with TypeORM](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/postgres_typeorm/). This page covers
what differs.

[Documentation](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/mysql/) · [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/mysql/) · [Changelog](https://syntaxarc.github.io/ArchiNest/community/changelog/) · [Issues](https://github.com/SyntaxArc/ArchiNest/issues)

Part of [ArchiNest](https://github.com/SyntaxArc/ArchiNest), a NestJS port of [ArchiPy](https://github.com/SyntaxArc/ArchiPy). Needs Node 22 or later and NestJS 12. The package is an ES module.

## Installation

```bash
npm install @archinest/core @archinest/mysql typeorm mysql2 @nestjs/common @nestjs/core reflect-metadata rxjs
```

## Configuration

`BaseConfig` has a `MYSQL` section. Its environment variables are named `MYSQL__FIELD`. Keep the password in the
environment or a secret store.

```bash
MYSQL__HOST=localhost
MYSQL__DATABASE=app
MYSQL__USERNAME=app
MYSQL__PASSWORD=change-me
MYSQL__SSL_MODE=required
```

| Field | Default | Meaning |
| --- | --- | --- |
| `HOST`, `PORT` | `localhost`, `3306` | Server |
| `USERNAME`, `PASSWORD`, `DATABASE` | `root`, empty, `app` | Credentials and database |
| `POOL__SIZE`, `POOL__MAX_OVERFLOW` | `20`, `1` | Their sum is the most connections the pool opens |
| `POOL__TIMEOUT` | `30` | Seconds to wait for a connection |
| `POOL__RECYCLE_SECONDS` | `600` | Close a connection that is idle this long, `0` for no limit. `mysql2` has no limit on the age of a connection |
| `CONNECT_TIMEOUT` | unset | Seconds to open a connection |
| `STATEMENT_TIMEOUT_MS` | unset | Session `max_execution_time` |
| `LOCK_WAIT_TIMEOUT_SECONDS` | unset | Session `innodb_lock_wait_timeout` |
| `ISOLATION_LEVEL` | `REPEATABLE READ` | Isolation level |
| `ECHO` | `false` | Query logging |
| `SYNCHRONIZE`, `MIGRATIONS_RUN` | `false` | Schema sync and migrations at startup |
| `MIGRATIONS_TABLE` | `migrations` | Migrations table |
| `COUNT_THRESHOLD`, `COUNT_CACHE__*` | | See [Search Totals](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/search_totals/) |

Sessions use the UTC time zone. The fields for search totals are described in [Search Totals](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/search_totals/).

`ISOLATION_LEVEL` is `READ UNCOMMITTED`, `READ COMMITTED`, `REPEATABLE READ` or `SERIALIZABLE`, and an empty value keeps
the level of the server. Any other value stops the startup.

### TLS

| `SSL_MODE` | Behaviour |
| --- | --- |
| empty | No TLS options are passed |
| `required` | Encrypts without checking the certificate |
| `verify_ca` | Also checks the certificate against the trusted authorities or `SSL_CA` |
| `verify_identity` | Also checks the host name |

`SSL_CA`, `SSL_CERT` and `SSL_KEY` are paths of PEM files. The certificate and key go together, and any of the three
needs `SSL_MODE`.

> **Note**
>
> MySQL 8 creates accounts with `caching_sha2_password`, and such an account needs TLS for its first login. Without
> `SSL_MODE` that login fails with `PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED`. It can look intermittent, because the server
> caches the password after one full login.

## Module wiring

Entities extend `MySQLBaseEntity`, `MySQLUpdatableEntity` or `MySQLDeletableEntity`. Do not use the
`TypeOrm*Entity` bases here: their `timestamptz` columns are PostgreSQL types.

`src/models/entities/user.entity.ts`

```ts
import 'reflect-metadata';
import { Column, Entity } from 'typeorm';
import { MySQLDeletableEntity } from '@archinest/mysql';

@Entity('users')
export class User extends MySQLDeletableEntity {
  @Column({ type: 'varchar', unique: true })
  username!: string;
}
```

`src/app.module.ts`

```ts
import { Module } from '@nestjs/common';
import { BaseConfig, ConfigModule } from '@archinest/core';
import { MySQLModule } from '@archinest/mysql';
import { User } from './models/entities/user.entity.js';

export class AppConfig extends BaseConfig {}

@Module({
  imports: [ConfigModule.forRoot(AppConfig), MySQLModule.forRoot({ entities: [User] })],
})
export class AppModule {}
```

A plain `imports: [MySQLModule]` connects with the `MYSQL` section and no entities. `config` overrides the global
section, `forRootAsync` takes `inject` and `useFactory`, and `overrides` merges raw TypeORM MySQL options over what the
section produced. `@Transactional()` and `@MySQLTransactional()` both use this database. To connect two databases, give
one of them a `name` and see [Named databases](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/postgres_typeorm/#named-databases).

## Usage

The logic runs in one transaction, so both users are stored or neither is.

`src/logics/user.logic.ts`

```ts
import { Injectable } from '@nestjs/common';
import { Transactional, FilterOperationType, type SearchResult } from '@archinest/core';
import { TypeOrmAdapterPort } from '@archinest/mysql';
import { User } from '../models/entities/user.entity.js';

@Injectable()
export class UserRepository {
  constructor(private readonly database: TypeOrmAdapterPort) {}

  create(username: string): Promise<User> {
    return this.database.create(Object.assign(new User(), { username }));
  }

  findByPrefix(prefix: string): Promise<SearchResult<User>> {
    return this.database.search(User, {
      filters: [{ field: 'username', operation: FilterOperationType.StartsWith, value: prefix }],
      pagination: { page: 1, pageSize: 20 },
    });
  }
}

@Injectable()
export class UserLogic {
  constructor(private readonly users: UserRepository) {}

  @Transactional()
  async registerPair(first: string, second: string): Promise<void> {
    await this.users.create(first);
    await this.users.create(second);
  }
}
```

MySQL cannot return inserted rows, so `bulkCreate` generates the UUIDs itself and reads the rows back to fill in
columns the database set. Text comparison follows the column collation, which ignores case by default.

## Error handling

| Cause | Error |
| --- | --- |
| Duplicate entry or foreign key violation | `DatabaseConstraintError` |
| Null in a required column, check violation | `DatabaseIntegrityError` |
| Data too long or out of range | `DatabaseQueryError` |
| Deadlock | `DatabaseDeadlockError` |
| Lock wait, query timeout or no free connection in time | `DatabaseTimeoutError` |
| Server unreachable or connection lost | `DatabaseConnectionError` |
| Out of memory, sort memory or connections | `DatabaseResourceExhaustedError` |
| Anything else | `DatabaseQueryError` |

A server that cannot be reached at startup stops the application with `DatabaseConnectionError`.

## Testing

`MySQLModule.forTesting()` provides the in-memory adapter, which needs no server. Register unique fields on it to
test conflicts. It does not check column types or run SQL.

`src/demo.ts`

```ts
import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { InMemoryTypeOrmAdapter, MySQLModule } from '@archinest/mysql';
import { UserLogic, UserRepository } from './logics/user.logic.js';
import { User } from './models/entities/user.entity.js';

@Module({
  imports: [MySQLModule.forTesting()],
  providers: [UserLogic, UserRepository],
})
class TestModule {}

const app = await NestFactory.createApplicationContext(TestModule, { logger: false });
app.get(InMemoryTypeOrmAdapter).registerUnique(User, ['username']);

await app.get(UserLogic).registerPair('alice', 'alice').catch((error: Error) => console.log(error.name));
console.log((await app.get(UserRepository).findByPrefix('a')).totalCount);

await app.close();
```

Output:

```text
DatabaseConstraintError
0
```

## See also

- [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/mysql/)
- [PostgreSQL with TypeORM](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/postgres_typeorm/)
- [Search Totals](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/search_totals/)
- [Transactions](https://syntaxarc.github.io/ArchiNest/tutorials/helpers/decorators/#transactions)

## License

[MIT](https://github.com/SyntaxArc/ArchiNest/blob/master/LICENSE)
