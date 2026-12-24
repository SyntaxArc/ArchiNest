import type {
  ElasticsearchBulkAction,
  ElasticsearchBulkOptions,
  ElasticsearchBulkResult,
  ElasticsearchDocument,
  ElasticsearchHit,
  ElasticsearchQuery,
  ElasticsearchRequestOptions,
  ElasticsearchResponse,
} from './elasticsearch.types.js';

export abstract class ElasticsearchPort {
  abstract ping(): Promise<boolean>;
  abstract index(
    index: string,
    document: ElasticsearchDocument,
    docId?: string,
    options?: ElasticsearchRequestOptions,
  ): Promise<ElasticsearchResponse>;
  abstract get(index: string, docId: string, options?: ElasticsearchRequestOptions): Promise<ElasticsearchResponse>;
  abstract search(
    index: string,
    query: ElasticsearchQuery,
    options?: ElasticsearchRequestOptions,
  ): Promise<ElasticsearchResponse>;
  abstract update(
    index: string,
    docId: string,
    doc: ElasticsearchDocument | undefined,
    options?: ElasticsearchRequestOptions,
  ): Promise<ElasticsearchResponse>;
  abstract delete(index: string, docId: string, options?: ElasticsearchRequestOptions): Promise<ElasticsearchResponse>;
  abstract bulk(
    actions: Iterable<ElasticsearchBulkAction> | AsyncIterable<ElasticsearchBulkAction>,
    options?: ElasticsearchBulkOptions,
  ): Promise<ElasticsearchBulkResult>;
  abstract scan(
    query?: ElasticsearchQuery,
    options?: ElasticsearchRequestOptions,
  ): AsyncIterable<ElasticsearchHit>;
  abstract createIndex(
    index: string,
    body?: ElasticsearchQuery,
    options?: ElasticsearchRequestOptions,
  ): Promise<ElasticsearchResponse>;
  abstract deleteIndex(index: string, options?: ElasticsearchRequestOptions): Promise<ElasticsearchResponse>;
  abstract exists(index: string, docId: string, options?: ElasticsearchRequestOptions): Promise<boolean>;
  abstract indexExists(index: string, options?: ElasticsearchRequestOptions): Promise<boolean>;
  abstract close(): Promise<void>;
}
