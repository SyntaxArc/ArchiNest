---
title: Elasticsearch Patterns
description: Repository, index alias, health check and tracing patterns for the ArchiNest Elasticsearch adapter.
---

# Elasticsearch Patterns

These patterns build on the adapter. Start with the [Elasticsearch](elasticsearch.md) page for configuration,
documents, search and bulk writes.

## Repository pattern

The repository turns documents into domain objects and keeps index names and query syntax away from the logic. A
missing document already raises `NotFoundError`, so the logic can replace it with its own domain error.

```ts title="src/repositories/article/article.repository.ts"
import { Injectable } from '@nestjs/common';
import { ElasticsearchPort } from '@archinest/elasticsearch';

export interface Article {
  title: string;
  author: string;
  views: number;
}

@Injectable()
export class ArticleRepository {
  static readonly INDEX = 'articles';

  constructor(private readonly elastic: ElasticsearchPort) {}

  async save(id: string, article: Article): Promise<void> {
    await this.elastic.index(ArticleRepository.INDEX, { ...article }, id);
  }

  async get(id: string): Promise<Article> {
    const response = await this.elastic.get(ArticleRepository.INDEX, id);
    return response['_source'] as Article;
  }

  async addView(id: string): Promise<void> {
    await this.elastic.update(ArticleRepository.INDEX, id, undefined, {
      script: { source: 'ctx._source.views += 1' },
      retry_on_conflict: 3,
    });
  }
}
```

```ts title="src/logics/article/article.logic.ts"
import { Injectable } from '@nestjs/common';
import { NotFoundError } from '@archinest/core';
import { ArticleRepository, type Article } from '../../repositories/article/article.repository.js';

export class ArticleNotFoundError extends NotFoundError {
  constructor(id: string) {
    super({ id }, { code: 'ARTICLE_NOT_FOUND' });
  }
}

@Injectable()
export class ArticleLogic {
  constructor(private readonly articles: ArticleRepository) {}

  async read(id: string): Promise<Article> {
    try {
      const article = await this.articles.get(id);
      await this.articles.addView(id);
      return article;
    } catch (error) {
      if (error instanceof NotFoundError) throw new ArticleNotFoundError(id);
      throw error;
    }
  }
}
```

`@Transactional()` does not apply here: Elasticsearch has no transactions across requests. The counter is changed by a
script on the server, so concurrent readers do not overwrite each other.

```ts title="src/demo.ts"
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { NotFoundError } from '@archinest/core';
import { ElasticsearchModule, type ElasticsearchPort } from '@archinest/elasticsearch';
import { ArticleLogic } from './logics/article/article.logic.js';
import { ArticleRepository } from './repositories/article/article.repository.js';

const stub: Partial<ElasticsearchPort> = {
  get: async () => {
    throw new NotFoundError();
  },
};

const app = await Test.createTestingModule({
  imports: [ElasticsearchModule.forTesting({ port: stub as ElasticsearchPort })],
  providers: [ArticleRepository, ArticleLogic],
}).compile();

await app.get(ArticleLogic).read('missing').catch((error: { code: string }) => console.log(error.code));
await app.close();
```

```text title="Output"
ARTICLE_NOT_FOUND
```

## Index alias strategy

Point the application at an alias and keep versioned indices behind it, so you can reindex without changing code. The
port has no alias methods, so use the client of `ElasticsearchAdapter`. Its errors are the client's own, not the
ArchiNest ones.

```ts title="src/repositories/article/article.alias.ts"
import type { ElasticsearchAdapter } from '@archinest/elasticsearch';

export async function moveAlias(elastic: ElasticsearchAdapter, from: string, to: string): Promise<void> {
  await elastic.createIndex(to, { mappings: { properties: { title: { type: 'text' } } } });
  await elastic.client.reindex({ source: { index: from }, dest: { index: to }, wait_for_completion: true });
  await elastic.client.indices.updateAliases({
    actions: [{ remove: { index: from, alias: 'articles' } }, { add: { index: to, alias: 'articles' } }],
  });
}
```

`updateAliases` applies both actions in one step, so readers never see a missing alias. Documents written to the old
index during the copy are not moved; pause writes or copy them again. Reindexing a large index takes longer than the
request timeout, so start it with `wait_for_completion: false` and follow the task.

## Connection health check

`ping()` returns `false` when the cluster cannot be reached and does not throw. Use it in a readiness check.

```ts title="src/configs/health/elasticsearch.health.ts"
import { Injectable } from '@nestjs/common';
import { ElasticsearchPort } from '@archinest/elasticsearch';

@Injectable()
export class ElasticsearchHealth {
  constructor(private readonly elastic: ElasticsearchPort) {}

  async check(): Promise<{ elasticsearch: { status: 'up' | 'down' } }> {
    return { elasticsearch: { status: (await this.elastic.ping()) ? 'up' : 'down' } };
  }
}
```

See [Health Checks and Shutdown](../health_checks.md) for wiring indicators into an endpoint.

## Tracing

The Elasticsearch client creates OpenTelemetry spans itself through the global OpenTelemetry API, so no separate
instrumentation is listed for it. When [Observability](../observability.md) has set up tracing, its requests appear in
the trace of the current request.

## See also

- [Elasticsearch](elasticsearch.md)
- [API reference](../../api_reference/adapters/elasticsearch.md)
- [Observability](../observability.md)
