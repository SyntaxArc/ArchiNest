<!-- Generated from docs/tutorials/adapters/elasticsearch.md by "npm run docs:readmes". Edit that page instead. -->

# @archinest/elasticsearch

`@archinest/elasticsearch` provides an adapter over the official `@elastic/elasticsearch` client. It reads its
settings from the configuration and raises the errors of `@archinest/core`.

[Documentation](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/elasticsearch/) · [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/elasticsearch/) · [Changelog](https://syntaxarc.github.io/ArchiNest/community/changelog/) · [Issues](https://github.com/SyntaxArc/ArchiNest/issues)

Part of [ArchiNest](https://github.com/SyntaxArc/ArchiNest), a NestJS port of [ArchiPy](https://github.com/SyntaxArc/ArchiPy). Needs Node 22 or later and NestJS 12. The package is an ES module.

## Installation

```bash
npm install @archinest/core @archinest/elasticsearch @nestjs/common @nestjs/core reflect-metadata rxjs
```

## Configuration

`BaseConfig` has an `ELASTIC` section. Nested fields are named `ELASTIC__SECTION__FIELD`. Set one way to
authenticate: an API key (`API_KEY` with `API_SECRET`), a user name with a password, or a bearer token on its own.

```bash
ELASTIC__HOSTS=https://es1.example.com:9200,https://es2.example.com:9200
ELASTIC__AUTH__API_KEY=key-id
ELASTIC__AUTH__API_SECRET=change-me
ELASTIC__TLS__CA_CERTS=/etc/ssl/es-ca.pem
ELASTIC__REQUEST_TIMEOUT=5
ELASTIC__RETRY__MAX_RETRIES=3
```

| Field | Default | Meaning |
| --- | --- | --- |
| `HOSTS` | `https://localhost:9200` | Node URLs |
| `CLOUD_ID` | empty | Elastic Cloud ID, used instead of `HOSTS`; sniffing is then off |
| `AUTH__USER_NAME`, `AUTH__PASSWORD`, `AUTH__BEARER` | empty | The other ways to authenticate |
| `REQUEST_TIMEOUT` | `1` | Seconds per request |
| `RETRY__MAX_RETRIES`, `RETRY__ON_TIMEOUT` | `1`, `true` | Retries and whether timeouts count |
| `RETRY__ON_STATUS` | `429,502,503,504` | Status codes that are retried |
| `RETRY__BACKOFF_BASE`, `RETRY__BACKOFF_CAP` | unset | Seconds; without a base there is no delay |
| `IGNORE_STATUS` | empty | Status codes returned instead of raised |
| `HTTP_COMPRESS` | `true` | Compress requests and responses |
| `CONNECTIONS_PER_NODE` | `10` | Connection pool size |
| `NODE_SELECTOR_CLASS` | `round_robin` | Or `random` |
| `DEAD_NODE_BACKOFF_FACTOR`, `MAX_DEAD_NODE_BACKOFF` | `1`, `300` | Seconds before a failed node is tried again |
| `SNIFFING__ON_START`, `SNIFFING__BEFORE_REQUESTS`, `SNIFFING__ON_NODE_FAILURE` | `false`, `false`, `true` | Node discovery |
| `SNIFFING__MIN_DELAY` | `60` | Sniffing interval with `BEFORE_REQUESTS`, in seconds |
| `TLS__VERIFY_CERTS` | `true` | Check the server certificate |
| `TLS__CA_CERTS`, `TLS__CLIENT_CERT`, `TLS__CLIENT_KEY` | empty | PEM file paths |
| `TLS__ASSERT_FINGERPRINT` | empty | Expected certificate fingerprint |
| `TLS__VERSION` | empty | Lowest version to accept: `TLSv1_2` or `TLSv1_3` |
| `TLS__CONTEXT` | unset | Extra options of `node:tls`, set in code |
| `OPAQUE_ID`, `HEADERS` | empty | Sent with every request |

> **Production settings**
>
> The default timeout of one second is short for aggregations and bulk requests. Sniffing on node failure is on by
> default; turn it off with `ELASTIC__SNIFFING__ON_NODE_FAILURE=false` behind a load balancer or proxy.

## Module wiring

`src/app.module.ts`

```ts
import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { BaseConfig, ConfigModule } from '@archinest/core';
import { ElasticsearchModule } from '@archinest/elasticsearch';

export class AppConfig extends BaseConfig {}

@Module({ imports: [ConfigModule.forRoot(AppConfig), ElasticsearchModule] })
export class AppModule {}
```

The module reads `ELASTIC` from the global configuration, is global and closes the client on shutdown. Inject
`ElasticsearchPort`, or `ElasticsearchAdapter`, whose `client` is the underlying client. Creating the adapter does not
contact the cluster; `ping()` returns `true` or `false`. For a second cluster, pass another section:
`ElasticsearchModule.forRoot({ config })`.

## Usage

### Indices

`src/repositories/article/article.index.ts`

```ts
import type { ElasticsearchPort } from '@archinest/elasticsearch';

export async function ensureIndex(search: ElasticsearchPort): Promise<void> {
  if (await search.indexExists('articles')) return;
  await search.createIndex('articles', {
    mappings: {
      properties: { title: { type: 'text' }, author: { type: 'keyword' }, views: { type: 'integer' } },
    },
  });
}
```

`deleteIndex` removes an index.

### Documents and search

The second argument of `search` is the request body. Methods take extra client parameters as a last `options`
argument, such as `refresh`; a key that appears in both raises `InvalidArgumentError`.

`src/repositories/article/article.repository.ts`

```ts
import { Injectable } from '@nestjs/common';
import { ElasticsearchPort } from '@archinest/elasticsearch';

@Injectable()
export class ArticleRepository {
  constructor(private readonly elastic: ElasticsearchPort) {}

  async save(id: string, title: string, author: string): Promise<void> {
    await this.elastic.index('articles', { title, author, views: 0 }, id, { refresh: 'wait_for' });
  }

  async titlesBy(author: string): Promise<string[]> {
    const response = await this.elastic.search('articles', { query: { term: { author } }, size: 20 });
    return response['hits'].hits.map((hit: { _source: { title: string } }) => hit._source.title);
  }

  async retitle(id: string, title: string): Promise<void> {
    await this.elastic.update('articles', id, { title });
  }

  async remove(id: string): Promise<void> {
    if (await this.elastic.exists('articles', id)) await this.elastic.delete('articles', id);
  }
}
```

`index` without an id lets the cluster create one and is never retried, so a timeout cannot store the document
twice. An `update` with a `script` is not retried either; pass the script in `options` and `undefined` as the
document.

```ts
import type { ElasticsearchPort } from '@archinest/elasticsearch';

export async function countView(elastic: ElasticsearchPort, id: string): Promise<void> {
  await elastic.update('articles', id, undefined, { script: { source: 'ctx._source.views += 1' } });
}
```

### Bulk writes

Each action has `_index`, an optional `_id`, `_source` and `_op_type` (`index` by default, `create`, `update` or
`delete`). An update takes `doc` or `script`. The actions may come from an array, a generator or an async generator.
`bulk` sends chunks of at most 500 actions and 100 MB, and returns the number of successful actions with the failed
items.

`src/repositories/article/article.import.ts`

```ts
import type { ElasticsearchBulkAction, ElasticsearchPort } from '@archinest/elasticsearch';

export async function importArticles(elastic: ElasticsearchPort, titles: readonly string[]): Promise<number> {
  const actions: ElasticsearchBulkAction[] = titles.map((title, index) => ({
    _index: 'articles',
    _id: `article-${index}`,
    _source: { title, views: 0 },
  }));
  const [succeeded] = await elastic.bulk(actions, { refresh: 'wait_for' });
  return succeeded;
}
```

The options are `chunkSize`, `maxChunkBytes`, `raiseOnError`, `statsOnly` (count the failures instead of listing them)
and the request parameters `index`, `pipeline`, `routing`, `refresh` and `timeout`.

> **Warning**
>
> The first failed item raises the error for its status, and `cause` holds the items of that chunk. With
> `raiseOnError: false`, `bulk` goes on and returns the failures. A delete of a missing document is a failure. A bulk request is not atomic, and earlier chunks stay written. A chunk is retried
> only when every action is safe to repeat, so give each one an `_id` and avoid scripts if you want retries.

### Scan

`scan` iterates over all matches with the scroll API, 1000 hits per request by default. When a shard does not answer,
`scan` raises an error instead of leaving hits out.

```ts
import type { ElasticsearchPort } from '@archinest/elasticsearch';

export async function countByAuthor(elastic: ElasticsearchPort, author: string): Promise<number> {
  let total = 0;
  for await (const _hit of elastic.scan({ query: { term: { author } } }, { index: 'articles' })) total += 1;
  return total;
}
```

## Error handling

| Failure | Error |
| --- | --- |
| `400` | `InvalidArgumentError` |
| `401`, `403` | `UnauthenticatedError`, `PermissionDeniedError` |
| `404` | `NotFoundError` |
| `409`, version conflict | `ConflictError` |
| Index already exists | `AlreadyExistsError` |
| `429` | `RateLimitExceededError` |
| `502`, `503`, `504` | `BadGatewayError`, `ServiceUnavailableError`, `GatewayTimeoutError` |
| Request timeout | `ConnectionTimeoutError` |
| No connection | `ServiceUnavailableError` |
| Anything else from the client | `InternalError` |

The client error is kept as `cause`. An invalid configuration raises `ConfigurationError`. A warning is logged when
credentials are used over `http://` or without certificate checks.

## Testing

`ElasticsearchModule.forTesting({ port })` binds `ElasticsearchPort` to an object you supply. Stub the methods that
the code under test calls.

`src/demo.ts`

```ts
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { ElasticsearchModule, type ElasticsearchPort } from '@archinest/elasticsearch';
import { ArticleRepository } from './repositories/article/article.repository.js';

const stub: Partial<ElasticsearchPort> = {
  search: async () => ({ hits: { hits: [{ _source: { title: 'Ports and adapters' } }] } }),
};

const app = await Test.createTestingModule({
  imports: [ElasticsearchModule.forTesting({ port: stub as ElasticsearchPort })],
  providers: [ArticleRepository],
}).compile();

console.log(await app.get(ArticleRepository).titlesBy('ada'));
await app.close();
```

Output:

```text
[ 'Ports and adapters' ]
```

## See also

- [Elasticsearch Patterns](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/elasticsearch_patterns/): repository, index aliases, health and tracing
- [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/elasticsearch/)
- [Configuration](https://syntaxarc.github.io/ArchiNest/tutorials/config_management/)
- [Error Handling](https://syntaxarc.github.io/ArchiNest/tutorials/error_handling/)

## License

[MIT](https://github.com/SyntaxArc/ArchiNest/blob/master/LICENSE)
