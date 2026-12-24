import type {
  AggregationDto,
  AggregationResult,
  HashDocumentUpsertDto,
  HybridQueryDto,
  HybridResult,
  IndexFieldConfig,
  IndexSchemaDto,
  JsonDocumentUpsertDto,
  JsonValue,
  RedisIndexType,
  SearchQueryDto,
} from '@archinest/core';
import type {
  HybridCursorOptions,
  HybridCursorResult,
  HybridSearchOptions,
  SearchCommandOptions,
  TimedSearchResult,
} from './search.types.js';

export abstract class RedisSearchHandlePort {
  abstract createIndex(schema: IndexSchemaDto, prefix: string, indexType?: RedisIndexType): Promise<boolean>;
  abstract dropIndex(deleteDocuments?: boolean): Promise<boolean>;
  abstract info(): Promise<Record<string, unknown>>;
  abstract alterSchemaAdd(fields: IndexFieldConfig | IndexFieldConfig[], indexType?: RedisIndexType): Promise<boolean>;
  abstract upsertHash(
    docId: string,
    fields: Record<string, string | number>,
    vectorField?: string,
    vector?: number[],
  ): Promise<boolean>;
  abstract upsertHashDto(document: HashDocumentUpsertDto): Promise<boolean>;
  abstract upsertJson(docId: string, payload: Record<string, JsonValue>, jsonPath?: string): Promise<boolean>;
  abstract upsertJsonDto(document: JsonDocumentUpsertDto): Promise<boolean>;
  abstract getDocument(docId: string): Promise<Record<string, unknown>>;
  abstract deleteDocument(docId: string, deleteActualDocument?: boolean): Promise<number>;
  abstract search(query: SearchQueryDto, options?: SearchCommandOptions): Promise<TimedSearchResult>;
  abstract rawSearch(query: SearchQueryDto, options?: SearchCommandOptions): Promise<unknown>;
  abstract hybridSearch(
    query: HybridQueryDto,
    params: Record<string, string | number | Buffer> | undefined,
    options: HybridSearchOptions & { cursor: HybridCursorOptions },
  ): Promise<HybridCursorResult>;
  abstract hybridSearch(
    query: HybridQueryDto,
    params?: Record<string, string | number | Buffer>,
    options?: HybridSearchOptions,
  ): Promise<HybridResult>;
  abstract aggregate(aggregation: AggregationDto, options?: SearchCommandOptions): Promise<AggregationResult>;
  abstract rawAggregate(aggregation: AggregationDto, options?: SearchCommandOptions): Promise<unknown>;
  abstract listAliases(): Promise<string[]>;
  abstract addAlias(alias: string): Promise<boolean>;
  abstract updateAlias(alias: string): Promise<boolean>;
  abstract deleteAlias(alias: string): Promise<boolean>;
}
