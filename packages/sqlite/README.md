# @archinest/sqlite

SQLite on the TypeORM adapter of `@archinest/postgres-typeorm`, the counterpart of ArchiPy's SQLAlchemy SQLite adapter. It uses Node's built-in `node:sqlite`, so there is no native module to build.

## Install

```
npm install @archinest/sqlite typeorm
```

## Wiring

```ts
import { SQLiteConfigSection } from '@archinest/core';
import { SQLiteModule } from '@archinest/sqlite';

SQLiteModule.forRoot({ config: new SQLiteConfigSection(), entities: [User] });
```

`forRootAsync` takes a factory. `forTesting({ entities })` opens a real in-memory database with the schema synchronized and foreign keys on. Entities extend `SQLiteBaseEntity`, `SQLiteUpdatableEntity` or `SQLiteDeletableEntity`.

## Settings

`SQLiteConfigSection` lives in `@archinest/core`, with environment names `SQLITE__FIELD`.

| Field | Default | Meaning |
| --- | --- | --- |
| `DATABASE` | `:memory:` | File path or `:memory:` |
| `BUSY_TIMEOUT_MS` | `5000` | Wait for a locked database |
| `FOREIGN_KEYS` | `false` | Enforce foreign keys |
| `SYNCHRONIZE`, `MIGRATIONS_RUN`, `MIGRATIONS_TABLE`, `LOGGING` | `false`, `false`, `migrations`, `false` | TypeORM options |
| `COUNT_THRESHOLD`, `COUNT_CACHE_IS_ENABLED`, `COUNT_CACHE_MAX_SIZE`, `COUNT_CACHE_TTL_SECONDS` | `10000`, `false`, `1000`, `60` | Search totals |

SQLite spans are not emitted, because there is no OpenTelemetry instrumentation for `node:sqlite`.
