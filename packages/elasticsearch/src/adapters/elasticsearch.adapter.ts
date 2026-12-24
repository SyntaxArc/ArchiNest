import type { OnModuleDestroy } from '@nestjs/common';
import { Client } from '@elastic/elasticsearch';
import { BaseConfig, DatabaseQueryError, InvalidArgumentError } from '@archinest/core';
import type { ElasticsearchConfigSection } from '@archinest/core';
import { bulkChunks } from '../internal/bulk-operations.js';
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
const BULK_CHUNK_BYTES = 104_857_600;

type BulkItem = Record<string, { status?: number; error?: { type?: string } }>;

function isFailed(item: BulkItem): boolean {
  return Object.values(item).some((result) => (result.status ?? 500) >= 300);
}

function positive(name: string, value: number): number {
  if (Number.isInteger(value) && value > 0) return value;
  throw new InvalidArgumentError({ argumentName: name, reason: 'must be a positive integer' });
}

function assertAllShards(shards: { total: number; successful: number; skipped?: number }): void {
  if (shards.successful + (shards.skipped ?? 0) >= shards.total) return;
  throw new DatabaseQueryError({ database: 'elasticsearch' }, { cause: new Error(`Scroll failed on shards: ${JSON.stringify(shards)}`) });
}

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
    actions: Iterable<ElasticsearchBulkAction> | AsyncIterable<ElasticsearchBulkAction>,
    options: ElasticsearchBulkOptions = {},
  ): Promise<ElasticsearchBulkResult> {
    const {
      statsOnly = false,
      raiseOnError = true,
      chunkSize = BULK_CHUNK_SIZE,
      maxChunkBytes = BULK_CHUNK_BYTES,
      ...parameters
    } = options;
    const limits = [positive('chunkSize', chunkSize), positive('maxChunkBytes', maxChunkBytes)] as const;
    let succeeded = 0;
    const failures: ElasticsearchResponse[] = [];
    for await (const chunk of bulkChunks(actions, ...limits)) {
      const items = await this.sendBulk(chunk.operations, chunk.isRepeatable, parameters);
      const failed = items.filter(isFailed);
      const [first] = failed.flatMap((item) => Object.values(item));
      if (raiseOnError && first !== undefined) throw errorForStatus(first.status, first.error?.type, { cause: items });
      succeeded += items.length - failed.length;
      failures.push(...failed);
    }
    return [succeeded, statsOnly ? failures.length : failures];
  }

  private async sendBulk(
    operations: Record<string, unknown>[],
    isRepeatable: boolean,
    parameters: Pick<ElasticsearchBulkOptions, 'refresh' | 'index' | 'pipeline' | 'routing' | 'timeout'>,
  ): Promise<BulkItem[]> {
    const response = await run(() =>
      this.client.bulk({ ...parameters, operations }, isRepeatable ? {} : { maxRetries: 0 }),
    );
    return response.items as unknown as BulkItem[];
  }

  async *scan(query: ElasticsearchQuery = {}, options: ElasticsearchRequestOptions = {}): AsyncIterable<ElasticsearchHit> {
    const params = { scroll: '5m', size: 1000, sort: ['_doc'], ...merged(query, options) };
    try {
      for await (const page of this.client.helpers.scrollSearch(params)) {
        assertAllShards(page.body._shards);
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
