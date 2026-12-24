import type { OnModuleDestroy } from '@nestjs/common';
import { Client } from '@elastic/elasticsearch';
import { BaseConfig, InvalidArgumentError } from '@archinest/core';
import type { ElasticsearchConfigSection } from '@archinest/core';
import { bulkOperations, isRepeatable } from '../internal/bulk-operations.js';
import { clientOptions } from '../internal/client-options.js';
import { errorForStatus, toElasticsearchError } from '../internal/error-mapping.js';
import { ElasticsearchPort } from '../ports/elasticsearch.port.js';
import type {
  ElasticsearchBulkAction,
  ElasticsearchBulkOptions,
  ElasticsearchBulkResult,
  ElasticsearchDocument,
  ElasticsearchHit,
  ElasticsearchQuery,
  ElasticsearchRequestOptions,
  ElasticsearchResponse,
} from '../ports/elasticsearch.types.js';

const BULK_CHUNK_SIZE = 500;

type BulkItem = Record<string, { status?: number; error?: { type?: string } }>;

function merged(body: ElasticsearchQuery | undefined, options: ElasticsearchRequestOptions): Record<string, unknown> {
  const repeated = Object.keys(body ?? {}).find((key) => key in options);
  if (repeated !== undefined) {
    throw new InvalidArgumentError({ argumentName: repeated, reason: 'specified both in the body and as an option' });
  }
  return { ...body, ...options };
}

async function run<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw toElasticsearchError(error);
  }
}

export class ElasticsearchAdapter extends ElasticsearchPort implements OnModuleDestroy {
  readonly client: Client;

  constructor(config: ElasticsearchConfigSection = BaseConfig.globalConfig().ELASTIC) {
    super();
    this.client = new Client(clientOptions(config));
  }

  async ping(): Promise<boolean> {
    try {
      return await this.client.ping();
    } catch {
      return false;
    }
  }

  async index(
    index: string,
    document: ElasticsearchDocument,
    docId?: string,
    options: ElasticsearchRequestOptions = {},
  ): Promise<ElasticsearchResponse> {
    return run(() =>
      this.client.index(
        { ...options, index, document, ...(docId === undefined ? {} : { id: docId }) },
        docId === undefined ? { maxRetries: 0 } : {},
      ),
    );
  }

  async get(index: string, docId: string, options: ElasticsearchRequestOptions = {}): Promise<ElasticsearchResponse> {
    return run(() => this.client.get({ ...options, index, id: docId }));
  }

  async search(
    index: string,
    query: ElasticsearchQuery,
    options: ElasticsearchRequestOptions = {},
  ): Promise<ElasticsearchResponse> {
    return run(() => this.client.search({ ...merged(query, options), index }));
  }

  async update(
    index: string,
    docId: string,
    doc: ElasticsearchDocument | undefined,
    options: ElasticsearchRequestOptions = {},
  ): Promise<ElasticsearchResponse> {
    return run(() =>
      this.client.update(
        { ...options, index, id: docId, ...(doc === undefined ? {} : { doc }) },
        'script' in options ? { maxRetries: 0 } : {},
      ),
    );
  }

  async delete(index: string, docId: string, options: ElasticsearchRequestOptions = {}): Promise<ElasticsearchResponse> {
    return run(() => this.client.delete({ ...options, index, id: docId }));
  }

  async bulk(
    actions: Iterable<ElasticsearchBulkAction>,
    options: ElasticsearchBulkOptions = {},
  ): Promise<ElasticsearchBulkResult> {
    const { statsOnly = false, refresh } = options;
    const pending = [...actions];
    let succeeded = 0;
    for (let start = 0; start < pending.length; start += BULK_CHUNK_SIZE) {
      const chunk = pending.slice(start, start + BULK_CHUNK_SIZE);
      const operations = chunk.flatMap(bulkOperations);
      const response = await run(() =>
        this.client.bulk(
          { operations, ...(refresh === undefined ? {} : { refresh }) },
          chunk.every(isRepeatable) ? {} : { maxRetries: 0 },
        ),
      );
      const items = response.items as unknown as BulkItem[];
      const failed = items.flatMap((item) => Object.values(item)).find((result) => (result.status ?? 500) >= 300);
      if (failed !== undefined) throw errorForStatus(failed.status, failed.error?.type, { cause: response.items });
      succeeded += items.length;
    }
    return [succeeded, statsOnly ? 0 : []];
  }

  async *scan(query: ElasticsearchQuery = {}, options: ElasticsearchRequestOptions = {}): AsyncIterable<ElasticsearchHit> {
    const params = { scroll: '5m', size: 1000, sort: ['_doc'], ...merged(query, options) };
    try {
      for await (const page of this.client.helpers.scrollSearch(params)) {
        yield* page.body.hits.hits as ElasticsearchHit[];
      }
    } catch (error) {
      throw toElasticsearchError(error);
    }
  }

  async createIndex(
    index: string,
    body?: ElasticsearchQuery,
    options: ElasticsearchRequestOptions = {},
  ): Promise<ElasticsearchResponse> {
    return run(() => this.client.indices.create({ ...merged(body, options), index }));
  }

  async deleteIndex(index: string, options: ElasticsearchRequestOptions = {}): Promise<ElasticsearchResponse> {
    return run(() => this.client.indices.delete({ ...options, index }));
  }

  async exists(index: string, docId: string, options: ElasticsearchRequestOptions = {}): Promise<boolean> {
    return run(() => this.client.exists({ ...options, index, id: docId }));
  }

  async indexExists(index: string, options: ElasticsearchRequestOptions = {}): Promise<boolean> {
    return run(() => this.client.indices.exists({ ...options, index }));
  }

  async close(): Promise<void> {
    await run(() => this.client.close());
  }

  async onModuleDestroy(): Promise<void> {
    await this.close();
  }
}
