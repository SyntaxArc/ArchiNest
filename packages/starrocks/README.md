# @archinest/starrocks

StarRocks over its MySQL protocol on the TypeORM adapter, the counterpart of ArchiPy's SQLAlchemy StarRocks adapter.

## Install

```
npm install @archinest/starrocks typeorm mysql2
```

## Wiring

```ts
import { StarRocksConfigSection } from '@archinest/core';
import { StarRocksModule } from '@archinest/starrocks';

StarRocksModule.forRoot({ config: new StarRocksConfigSection(), entities: [Event] });
```

`forRootAsync` takes a factory, and `forTesting()` provides the in-memory adapter.

## Settings

`StarRocksConfigSection` extends `MySQLConfigSection` with the environment names `STARROCKS__FIELD`. It differs in `PORT` (`9030`), `CONNECT_TIMEOUT_MS` (`10000`) and `ISOLATION_LEVEL`, which must be `READ COMMITTED`. `CATALOG` is accepted and not used, as in ArchiPy's connection URL.

## Differences from MySQL

- Every session enables SQL transactions.
- There are no savepoints, so `nested` propagation throws `InvalidArgumentError`.
- Inserted and updated rows are not read back. Values that the database generates are not filled into the entity.
- Create tables with StarRocks DDL. Do not turn on `SYNCHRONIZE`.
