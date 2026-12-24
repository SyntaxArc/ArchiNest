export type ElasticsearchDocument = Record<string, unknown>;
export type ElasticsearchQuery = Record<string, unknown>;
export type ElasticsearchResponse = Record<string, any>;
export type ElasticsearchRequestOptions = Record<string, unknown>;

export interface ElasticsearchBulkAction {
  _op_type?: 'index' | 'create' | 'update' | 'delete';
  _index?: string;
  _id?: string;
  _source?: ElasticsearchDocument;
  [field: string]: unknown;
}

export interface ElasticsearchHit {
  _index: string;
  _id?: string;
  _source?: ElasticsearchDocument;
  [field: string]: unknown;
}

export interface ElasticsearchBulkOptions {
  statsOnly?: boolean;
  refresh?: boolean | 'wait_for';
  chunkSize?: number;
  maxChunkBytes?: number;
  raiseOnError?: boolean;
  index?: string;
  pipeline?: string;
  routing?: string;
  timeout?: string;
}

export type ElasticsearchBulkResult = [succeeded: number, errors: ElasticsearchResponse[] | number];
