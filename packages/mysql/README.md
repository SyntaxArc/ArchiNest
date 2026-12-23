# @archinest/mysql

MySQL on the TypeORM adapter of `@archinest/postgres-typeorm`, the counterpart of ArchiPy's SQLAlchemy MySQL adapter. Queries, `@Atomic()`, search helpers, error mapping and the adapter API are described in that package's README and behave the same here.

## Install

```
npm install @archinest/mysql typeorm mysql2
```

## Wiring

```ts
import { MySQLConfigSection } from '@archinest/core';
import { MySQLModule } from '@archinest/mysql';

MySQLModule.forRoot({ config: new MySQLConfigSection(), entities: [User] });
```

`forRootAsync` takes a factory, and `forTesting()` provides the in-memory adapter. Entities extend `MySQLBaseEntity`, `MySQLUpdatableEntity` or `MySQLDeletableEntity`.

## Settings

`MySQLConfigSection` lives in `@archinest/core`, with environment names `MYSQL__FIELD`.

| Field | Default | Meaning |
| --- | --- | --- |
| `HOST`, `PORT`, `USERNAME`, `PASSWORD`, `DATABASE` | `localhost`, `3306`, `root`, empty, `app` | Server and credentials |
| `POOL_SIZE` | `10` | Pool size |
| `SSL_MODE` | empty | Empty, `required`, `verify_ca` or `verify_identity` |
| `SSL_CA`, `SSL_CERT`, `SSL_KEY` | empty | PEM file paths. Cert and key go together |
| `CONNECT_TIMEOUT_MS` | `0` | Driver default when `0` |
| `STATEMENT_TIMEOUT_MS`, `LOCK_WAIT_TIMEOUT_SECONDS` | `0` | Session `max_execution_time` and `innodb_lock_wait_timeout` |
| `ISOLATION_LEVEL` | `REPEATABLE READ` | Session isolation level |
| `SYNCHRONIZE`, `MIGRATIONS_RUN`, `MIGRATIONS_TABLE`, `LOGGING` | `false`, `false`, `migrations`, `false` | TypeORM options |
| `COUNT_THRESHOLD`, `COUNT_CACHE_IS_ENABLED`, `COUNT_CACHE_MAX_SIZE`, `COUNT_CACHE_TTL_SECONDS` | `10000`, `false`, `1000`, `60` | Search totals |

MySQL 8 and later create accounts with `caching_sha2_password`, and such an account needs TLS: set `SSL_MODE`. Without it the first login fails with `PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED`, because the driver refuses to fetch the server's public key over a plain connection. The failure can look intermittent, since the server caches the password after one full login. A stock server generates its own certificates, so `required` works at once and `verify_ca` with its `ca.pem` also checks who signed the certificate.

Sessions use UTC. TypeORM assigns `CURRENT_TIMESTAMP` without a precision to update and soft delete dates, which drops the fraction of a second and can put `updatedAt` before `createdAt`; the driver of this package sends `CURRENT_TIMESTAMP(6)` in those `UPDATE` statements. A `DataSource` built without it keeps TypeORM's behaviour. `overrides` merges raw TypeORM MySQL options over what the section produced.
