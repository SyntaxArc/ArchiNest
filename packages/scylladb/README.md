<!-- Generated from docs/tutorials/adapters/scylladb.md by "npm run docs:readmes". Edit that page instead. -->

# @archinest/scylladb

`@archinest/scylladb` provides an adapter for ScyllaDB and Cassandra on top of `cassandra-driver`. It offers raw CQL,
table helpers, prepared statement caching, retries, a health check and the errors of `@archinest/core`.

[Documentation](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/scylladb/) · [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/scylladb/) · [Changelog](https://syntaxarc.github.io/ArchiNest/community/changelog/) · [Issues](https://github.com/SyntaxArc/ArchiNest/issues)

Part of [ArchiNest](https://github.com/SyntaxArc/ArchiNest), a NestJS port of [ArchiPy](https://github.com/SyntaxArc/ArchiPy). Needs Node 22 or later and NestJS 12. The package is an ES module.

## Installation

```bash
npm install @archinest/core @archinest/scylladb @nestjs/common @nestjs/core reflect-metadata rxjs
```

## Configuration

`BaseConfig` has a `SCYLLADB` section. Nested fields are named `SCYLLADB__SECTION__FIELD`, and lists take comma
separated values or a JSON array.

```bash
SCYLLADB__CONTACT_POINTS=node1.example.com,node2.example.com
SCYLLADB__KEYSPACE=shop
SCYLLADB__USERNAME=app
SCYLLADB__PASSWORD=change-me
SCYLLADB__LOCAL_DC=datacenter1
SCYLLADB__CONSISTENCY_LEVEL=LOCAL_QUORUM
SCYLLADB__TLS__IS_ENABLED=true
```

| Field | Default | Meaning |
| --- | --- | --- |
| `CONTACT_POINTS`, `PORT` | `127.0.0.1`, `9042` | Initial nodes |
| `KEYSPACE` | empty | Keyspace selected on connect |
| `USERNAME`, `PASSWORD` | empty | Set both or neither |
| `LOCAL_DC` | empty | Prefer this datacenter |
| `PROTOCOL_VERSION` | `4` | `3` or `4` |
| `CONNECT_TIMEOUT`, `REQUEST_TIMEOUT` | `10`, `10` | Seconds |
| `HEALTH_CHECK_TIMEOUT` | `5` | Seconds |
| `CONSISTENCY_LEVEL` | `ONE` | Default consistency |
| `SERIAL_CONSISTENCY_LEVEL` | empty | `SERIAL` or `LOCAL_SERIAL` for conditional writes |
| `ADDRESS_TRANSLATION_ENABLED` | `false` | Use the first contact point for every node address |
| `PREPARED_CACHE__IS_ENABLED`, `PREPARED_CACHE__SIZE`, `PREPARED_CACHE__TTL_SECONDS` | `true`, `100`, `3600` | Prepared statement cache |
| `RETRY__POLICY` | `EXPONENTIAL_BACKOFF` | Or `FALLTHROUGH` for no retries |
| `RETRY__MAX_NUM_RETRIES`, `RETRY__MIN_INTERVAL`, `RETRY__MAX_INTERVAL` | `3`, `0.1`, `10` | Attempts and delay in seconds |
| `RECONNECTION__POLICY` | empty | Driver default, `CONSTANT` or `EXPONENTIAL` |
| `RECONNECTION__BASE_DELAY`, `RECONNECTION__MAX_DELAY` | `1`, `600` | Seconds between attempts |
| `RECONNECTION__MAX_ATTEMPTS` | unset | Attempts for a node that is down. Needs a policy |
| `SPECULATIVE_EXECUTION__DELAY` | unset | Seconds before the query also goes to another node |
| `SPECULATIVE_EXECUTION__MAX_ATTEMPTS` | `2` | Most extra nodes for one query |
| `HEARTBEAT__IDLE_INTERVAL` | unset | Seconds of idleness before a heartbeat |
| `REPLICATION__STRATEGY` | `NetworkTopologyStrategy` | Or `SimpleStrategy` |
| `REPLICATION__CONFIG` | `{"datacenter1":1}` | Replicas per datacenter |
| `ENABLE_CONNECTION_POOL_MONITORING` | `false` | Fill `getPoolStats()` |

> **Production settings**
>
> TLS is off by default, so the password travels unencrypted. Enable `TLS__IS_ENABLED`, and keep
> `TLS__VERIFY_MODE` at `CERT_REQUIRED` and `TLS__CHECK_HOSTNAME` on. `TLS__CA_FILE`, `TLS__CERT_FILE`,
> `TLS__KEY_FILE` and `TLS__SERVER_NAME` are optional. The default replication keeps one copy of the data.

## Module wiring

`src/app.module.ts`

```ts
import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { BaseConfig, ConfigModule } from '@archinest/core';
import { ScyllaDBModule } from '@archinest/scylladb';

export class AppConfig extends BaseConfig {}

@Module({ imports: [ConfigModule.forRoot(AppConfig), ScyllaDBModule] })
export class AppModule {}
```

The module reads `SCYLLADB` from the global configuration, is global, connects at startup and closes on shutdown. Inject
`ScyllaDBPort`, or `ScyllaDBAdapter`. For a second cluster, pass another section: `ScyllaDBModule.forRoot({ config })`.
Outside NestJS, `await ScyllaDBAdapter.create()` returns a connected adapter, and `close()` releases it.

## Usage

### Keyspace and tables

`src/repositories/schema.ts`

```ts
import type { ScyllaDBPort } from '@archinest/scylladb';

export async function createSchema(scylla: ScyllaDBPort): Promise<void> {
  await scylla.createKeyspace('shop', 3);
  await scylla.useKeyspace('shop');
  await scylla.createTable(
    'CREATE TABLE IF NOT EXISTS sessions (user_id uuid, id uuid, device text, PRIMARY KEY (user_id, id))',
  );
}
```

`createKeyspace` takes the replication strategy from the configuration; the second argument replaces the replica
count. `useKeyspace` changes the keyspace for every user of the adapter.

### Insert, select, update and delete

The helpers bind values as parameters and accept only plain identifiers for table and column names.

`src/repositories/session.repository.ts`

```ts
import { Injectable } from '@nestjs/common';
import { ScyllaDBPort, type ScyllaDBRow } from '@archinest/scylladb';

@Injectable()
export class SessionRepository {
  constructor(private readonly scylla: ScyllaDBPort) {}

  async open(userId: string, id: string, device: string): Promise<void> {
    await this.scylla.insert('sessions', { user_id: userId, id, device }, { ttl: 1800 });
  }

  list(userId: string): Promise<ScyllaDBRow[]> {
    return this.scylla.select('sessions', { columns: ['id', 'device'], conditions: { user_id: userId }, limit: 50 });
  }

  async rename(userId: string, id: string, device: string): Promise<void> {
    await this.scylla.update('sessions', { device }, { user_id: userId, id });
  }

  async close(userId: string, id: string): Promise<void> {
    await this.scylla.delete('sessions', { user_id: userId, id });
  }

  has(userId: string, id: string): Promise<boolean> {
    return this.scylla.exists('sessions', { user_id: userId, id });
  }
}
```

`ttl` is in seconds, on `insert` and `update`. `select` reads all result pages. `count` and `exists` with conditions
add `ALLOW FILTERING`, which is expensive unless the conditions include the partition key. A count of a whole large
table is expensive too.

### CQL, prepared statements and batches

`execute` takes `?` or `:name` placeholders. A batch runs statements together; keep them in one partition.

```ts
import type { ScyllaDBPort } from '@archinest/scylladb';

export async function claimDevice(scylla: ScyllaDBPort, userId: string, id: string): Promise<boolean> {
  const result = await scylla.execute('INSERT INTO sessions (user_id, id) VALUES (?, ?) IF NOT EXISTS', [userId, id]);
  return result.wasApplied();
}

export async function renameAll(scylla: ScyllaDBPort, userId: string, ids: readonly string[]): Promise<void> {
  const statement = await scylla.prepare('UPDATE sessions SET device = ? WHERE user_id = ? AND id = ?');
  await scylla.batchExecute(
    ids.map((id) => [statement, ['shared', userId, id]] as const),
    'UNLOGGED',
  );
}
```

> **Note**
>
> `insert` with `ifNotExists: true` returns nothing, so it cannot tell whether the row was written. Use `execute`
> and `wasApplied()` when you need to know.

The batch type is `LOGGED` (default), `UNLOGGED` or `COUNTER`.

### Retries

The adapter retries with a doubling delay. Every call is retried when the cluster reports that it is unavailable, when a
read timed out although enough replicas answered, and when a batch failed while writing its log. A lost connection, an
overloaded node or a server error is retried only for operations that are safe to repeat: the helpers other than a
conditional insert, and prepared statements marked `isIdempotent`. Raw `execute`, `createTable` and `batchExecute` do not
count as safe to repeat. Other write timeouts are never retried, because the write may have been applied.

### Health and pool statistics

`healthCheck()` never throws. `getPoolStats()` returns connections and in-flight queries per node when monitoring is
enabled.

```ts
import type { ScyllaDBPort } from '@archinest/scylladb';

export async function isReady(scylla: ScyllaDBPort): Promise<boolean> {
  const { status } = await scylla.healthCheck();
  return status === 'healthy';
}
```

## Error handling

| Failure | Error |
| --- | --- |
| Table does not exist | `NotFoundError` |
| No node available, or cluster unavailable | `ServiceUnavailableError` |
| Read, write or client timeout | `ConnectionTimeoutError` |
| Wrong user name or password | `InvalidCredentialsError` |
| Invalid query, argument or permission | `InvalidArgumentError` |
| Protocol mismatch | `ConfigurationError` |
| Socket failure | `NetworkError` |
| Other connection failure at startup | `DatabaseConnectionError` |
| Other query failure | `DatabaseQueryError` |

The driver error is kept as `cause`. An invalid configuration raises `InvalidArgumentError` before any connection,
and calling a closed adapter raises `ServiceUnavailableError`.

## Testing

`ScyllaDBModule.forTesting({ port })` binds `ScyllaDBPort` to an object you supply. Stub the methods that the code
under test calls.

`src/demo.ts`

```ts
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { ScyllaDBModule, type ScyllaDBPort } from '@archinest/scylladb';
import { SessionRepository } from './repositories/session.repository.js';

const stub: Partial<ScyllaDBPort> = { exists: async (_table, conditions) => conditions['id'] === 'known' };

const app = await Test.createTestingModule({
  imports: [ScyllaDBModule.forTesting({ port: stub as ScyllaDBPort })],
  providers: [SessionRepository],
}).compile();
const sessions = app.get(SessionRepository);

console.log(await sessions.has('user', 'known'), await sessions.has('user', 'other'));
await app.close();
```

Output:

```text
true false
```

## See also

- [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/scylladb/)
- [Configuration](https://syntaxarc.github.io/ArchiNest/tutorials/config_management/)
- [Error Handling](https://syntaxarc.github.io/ArchiNest/tutorials/error_handling/)
- [Health Checks and Shutdown](https://syntaxarc.github.io/ArchiNest/tutorials/health_checks/)
- [Observability](https://syntaxarc.github.io/ArchiNest/tutorials/observability/): the `cassandra-driver` instrumentation traces queries

## License

[MIT](https://github.com/SyntaxArc/ArchiNest/blob/master/LICENSE)
