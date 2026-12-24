<!-- Generated from docs/tutorials/adapters/starrocks.md by "npm run docs:readmes". Edit that page instead. -->

# @archinest/starrocks

`@archinest/starrocks` talks to StarRocks over its MySQL protocol and runs the TypeORM adapter described in
[PostgreSQL with TypeORM](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/postgres_typeorm/). StarRocks is an analytical database, so several behaviours differ.

[Documentation](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/starrocks/) · [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/starrocks/) · [Changelog](https://syntaxarc.github.io/ArchiNest/community/changelog/) · [Issues](https://github.com/SyntaxArc/ArchiNest/issues)

Part of [ArchiNest](https://github.com/SyntaxArc/ArchiNest), a NestJS port of [ArchiPy](https://github.com/SyntaxArc/ArchiPy). Needs Node 22 or later and NestJS 12. The package is an ES module.

## Installation

```bash
npm install @archinest/core @archinest/starrocks typeorm mysql2 @nestjs/common @nestjs/core reflect-metadata rxjs
```

## Configuration

`BaseConfig` has a `STARROCKS` section with environment names `STARROCKS__FIELD`. It has the fields of the
[MySQL](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/mysql/#configuration) section with these differences.

| Field | Default | Meaning |
| --- | --- | --- |
| `PORT` | `9030` | Query port of the frontend |
| `CONNECT_TIMEOUT` | `10` | Seconds to open a connection |
| `ISOLATION_LEVEL` | `READ COMMITTED` | The only accepted value |
| `CATALOG` | empty | Accepted but not used |

```bash
STARROCKS__HOST=starrocks.example.com
STARROCKS__DATABASE=analytics
STARROCKS__USERNAME=app
STARROCKS__PASSWORD=change-me
```

Every session turns on SQL transactions and uses the UTC time zone.

## Module wiring

Create the tables with StarRocks DDL and leave `SYNCHRONIZE` off.

`src/models/entities/event.entity.ts`

```ts
import 'reflect-metadata';
import { Column, Entity } from 'typeorm';
import { StarRocksBaseEntity } from '@archinest/starrocks';

@Entity('events')
export class Event extends StarRocksBaseEntity {
  @Column({ type: 'varchar' })
  name!: string;

  @Column({ type: 'int' })
  amount!: number;
}
```

`src/app.module.ts`

```ts
import { Module } from '@nestjs/common';
import { BaseConfig, ConfigModule } from '@archinest/core';
import { StarRocksModule } from '@archinest/starrocks';
import { Event } from './models/entities/event.entity.js';

export class AppConfig extends BaseConfig {}

@Module({
  imports: [ConfigModule.forRoot(AppConfig), StarRocksModule.forRoot({ entities: [Event] })],
})
export class AppModule {}
```

A plain `imports: [StarRocksModule]` connects with the `STARROCKS` section and no entities. `config` overrides the
global section, and `forRootAsync` takes `inject` and `useFactory`.

## Usage

### Insert in batches and query

`bulkCreate` sends one `INSERT` statement, which is the efficient way to load rows. Aggregations are easiest to
write as SQL, so the repository depends on `TypeOrmAdapter` for `execute`.

`src/repositories/event.repository.ts`

```ts
import { Injectable } from '@nestjs/common';
import { TypeOrmAdapter } from '@archinest/starrocks';
import { Event } from '../models/entities/event.entity.js';

export interface EventTotal {
  name: string;
  total: string;
}

@Injectable()
export class EventRepository {
  constructor(private readonly database: TypeOrmAdapter) {}

  record(rows: readonly { name: string; amount: number }[]): Promise<Event[]> {
    return this.database.bulkCreate(rows.map((row) => Object.assign(new Event(), row)));
  }

  totals(): Promise<EventTotal[]> {
    return this.database.execute<EventTotal[]>('SELECT name, SUM(amount) AS total FROM events GROUP BY name');
  }
}
```

### Transactions

`@Transactional()` and `@StarRocksTransactional()` work as on the other databases, with one exception: StarRocks has no
savepoints, so `nested` propagation and `savepoint: true` throw `InvalidArgumentError`.

`src/logics/event.logic.ts`

```ts
import { Injectable } from '@nestjs/common';
import { Transactional } from '@archinest/core';
import { EventRepository } from '../repositories/event.repository.js';

@Injectable()
export class EventLogic {
  constructor(private readonly events: EventRepository) {}

  @Transactional()
  async importBatch(names: readonly string[]): Promise<void> {
    await this.events.record(names.map((name) => ({ name, amount: 1 })));
  }
}
```

### Writes are not read back

Inserted and updated rows are not selected again. The adapter fills `uuid`, `createdAt` and `updatedAt` in the
application before it writes, but other values that the database generates are not set on the entity. `update`
returns the loaded row merged with your changes.

> **Warning**
>
> StarRocks limits which tables accept `UPDATE` and `DELETE`, depending on the table model. It also does not enforce
> unique constraints in the way MySQL does, so do not rely on `DatabaseConstraintError` to reject duplicates.

Text filters are sent without an `ESCAPE` clause. Search totals are always exact.

## Error handling

The driver speaks the MySQL protocol, so errors are mapped as on [MySQL](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/mysql/#error-handling). A memory limit
reported by StarRocks becomes `DatabaseResourceExhaustedError`.

## Testing

`StarRocksModule.forTesting()` provides the in-memory adapter. It runs no SQL, so give raw queries an answer with
`stubExecute`.

`src/demo.ts`

```ts
import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { InMemoryTypeOrmAdapter, StarRocksModule, TypeOrmAdapterPort } from '@archinest/starrocks';
import { Event } from './models/entities/event.entity.js';

@Module({ imports: [StarRocksModule.forTesting()] })
class TestModule {}

const app = await NestFactory.createApplicationContext(TestModule, { logger: false });
app.get(InMemoryTypeOrmAdapter).stubExecute(() => [{ name: 'signup', total: '3' }]);
const database = app.get<TypeOrmAdapterPort>(TypeOrmAdapterPort);

await database.create(Object.assign(new Event(), { name: 'signup', amount: 3 }));
console.log((await database.search(Event)).totalCount);
console.log(await database.execute('SELECT name, SUM(amount) AS total FROM events GROUP BY name'));

await app.close();
```

Output:

```text
1
[ { name: 'signup', total: '3' } ]
```

`EventRepository` depends on the concrete `TypeOrmAdapter`, which the testing module does not provide. Test such a
repository against a StarRocks server, or make it depend on `TypeOrmAdapterPort`.

## See also

- [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/starrocks/)
- [MySQL](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/mysql/)
- [PostgreSQL with TypeORM](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/postgres_typeorm/)
- [Search Totals](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/search_totals/)
- [Transactions](https://syntaxarc.github.io/ArchiNest/tutorials/helpers/decorators/#transactions)

## License

[MIT](https://github.com/SyntaxArc/ArchiNest/blob/master/LICENSE)
