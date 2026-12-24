import type { Redis } from 'ioredis';
import { RedisIndexType } from '@archinest/core';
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
  SearchQueryDto,
} from '@archinest/core';
import type { RedisConnection } from '../../internal/connection.js';
import { guarded } from '../../internal/error-mapping.js';
import { aggregationArguments, collectAlias } from './aggregation-arguments.js';
import { hybridArguments, parseHybridCursorReply, parseHybridReply } from './hybrid.js';
import { searchArguments } from './query-arguments.js';
import { createIndexArguments, fieldArguments } from './schema-arguments.js';
import type { CommandArgument } from './schema-arguments.js';
import {
  binarySafe,
  indexTypeOf,
  pairs,
  parseAggregateReply,
  parseInfoReply,
  parseNames,
  parseSearchReply,
  textOf,
} from './search-replies.js';
import { RedisSearchHandlePort } from './search.port.js';
import type {
  HybridCursorOptions,
  HybridCursorResult,
  HybridSearchOptions,
  SearchCommandOptions,
  TimedSearchResult,
} from './search.types.js';
import { packVector } from './vectors.js';

export async function searchCommand(
  connection: RedisConnection,
  command: string,
  args: CommandArgument[],
): Promise<unknown> {
  if (!connection.isCluster) return connection.writer.callBuffer(command, ...args);
  if (connection.masters().length === 0) await connection.writer.ping();
  const [node] = connection.masters();
  return (node ?? connection.writer).callBuffer(command, ...args);
}

export async function listSearchIndexes(connection: RedisConnection): Promise<string[]> {
  return guarded(async () => parseNames(await searchCommand(connection, 'FT._LIST', [])));
}

export class RedisSearchHandle extends RedisSearchHandlePort {
  private indexType: RedisIndexType | undefined;

  constructor(
    private readonly connection: RedisConnection,
    private readonly indexName: string,
  ) {
    super();
  }

  private get data(): Redis {
    return this.connection.writer;
  }

  private send(command: string, ...args: CommandArgument[]): Promise<unknown> {
    return guarded(() => searchCommand(this.connection, command, args));
  }

  private async accepted(command: string, ...args: CommandArgument[]): Promise<boolean> {
    return textOf(await this.send(command, ...args)) === 'OK';
  }

  async createIndex(schema: IndexSchemaDto, prefix: string, indexType?: RedisIndexType): Promise<boolean> {
    const resolved = indexType ?? schema.indexType;
    this.indexType = resolved;
    return this.accepted('FT.CREATE', ...createIndexArguments(this.indexName, schema, prefix, resolved));
  }

  async dropIndex(deleteDocuments = false): Promise<boolean> {
    return this.accepted('FT.DROPINDEX', this.indexName, ...(deleteDocuments ? ['DD'] : []));
  }

  async info(): Promise<Record<string, unknown>> {
    return parseInfoReply(await this.send('FT.INFO', this.indexName));
  }

  async alterSchemaAdd(fields: IndexFieldConfig | IndexFieldConfig[], indexType?: RedisIndexType): Promise<boolean> {
    this.indexType = indexType ?? this.indexType ?? indexTypeOf(await this.info());
    const list = Array.isArray(fields) ? fields : [fields];
    return this.accepted('FT.ALTER', this.indexName, 'SCHEMA', 'ADD', ...fieldArguments(list, this.indexType));
  }

  async upsertHash(
    docId: string,
    fields: Record<string, string | number>,
    vectorField?: string,
    vector?: number[],
  ): Promise<boolean> {
    const mapping: CommandArgument[] = Object.entries(fields).flat();
    if (vectorField !== undefined && vector !== undefined) mapping.push(vectorField, packVector(vector));
    if (mapping.length > 0) await guarded(() => this.data.hset(docId, ...mapping));
    return true;
  }

  async upsertHashDto(document: HashDocumentUpsertDto): Promise<boolean> {
    return this.upsertHash(document.docId, document.fields, document.vectorField, document.vector);
  }

  async upsertJson(docId: string, payload: Record<string, JsonValue>, jsonPath = '$'): Promise<boolean> {
    await guarded(() => this.data.call('JSON.SET', docId, jsonPath, JSON.stringify(payload)));
    return true;
  }

  async upsertJsonDto(document: JsonDocumentUpsertDto): Promise<boolean> {
    return this.upsertJson(document.docId, document.payload, document.jsonPath);
  }

  async getDocument(docId: string): Promise<Record<string, unknown>> {
    return guarded(async () => {
      if ((await this.data.type(docId)) === 'ReJSON-RL') {
        const raw = (await this.data.call('JSON.GET', docId, '$')) as string;
        const [payload] = JSON.parse(raw) as Record<string, unknown>[];
        return { id: docId, ...payload };
      }
      const reply = await this.data.callBuffer('HGETALL', docId);
      return { id: docId, ...Object.fromEntries(pairs(reply).map(([name, value]) => [name, binarySafe(value)])) };
    });
  }

  async deleteDocument(docId: string, deleteActualDocument = true): Promise<number> {
    if (deleteActualDocument) return guarded(() => this.data.del(docId));
    return Number(await this.send('FT.DEL', this.indexName, docId));
  }

  async search(query: SearchQueryDto, options: SearchCommandOptions = {}): Promise<TimedSearchResult> {
    const started = performance.now();
    const reply = await this.rawSearch(query, options);
    return { ...parseSearchReply(reply), durationMs: performance.now() - started };
  }

  async rawSearch(query: SearchQueryDto, options: SearchCommandOptions = {}): Promise<unknown> {
    const extra = options.extraArguments ?? [];
    return this.send('FT.SEARCH', ...searchArguments(this.indexName, query), ...extra);
  }

  hybridSearch(
    query: HybridQueryDto,
    params: Record<string, string | number | Buffer> | undefined,
    options: HybridSearchOptions & { cursor: HybridCursorOptions },
  ): Promise<HybridCursorResult>;
  hybridSearch(
    query: HybridQueryDto,
    params?: Record<string, string | number | Buffer>,
    options?: HybridSearchOptions,
  ): Promise<HybridResult>;
  async hybridSearch(
    query: HybridQueryDto,
    params?: Record<string, string | number | Buffer>,
    options: HybridSearchOptions = {},
  ): Promise<HybridResult | HybridCursorResult> {
    const reply = await this.send('FT.HYBRID', ...hybridArguments(this.indexName, query, params, options));
    return options.cursor === undefined ? parseHybridReply(reply) : parseHybridCursorReply(reply);
  }

  async aggregate(aggregation: AggregationDto, options: SearchCommandOptions = {}): Promise<AggregationResult> {
    return parseAggregateReply(await this.rawAggregate(aggregation, options), collectAlias(aggregation));
  }

  async rawAggregate(aggregation: AggregationDto, options: SearchCommandOptions = {}): Promise<unknown> {
    const extra = options.extraArguments ?? [];
    return this.send('FT.AGGREGATE', ...aggregationArguments(this.indexName, aggregation), ...extra);
  }

  async listAliases(): Promise<string[]> {
    return parseNames(await this.send('FT.ALIASLIST', this.indexName)).sort();
  }

  async addAlias(alias: string): Promise<boolean> {
    return this.accepted('FT.ALIASADD', alias, this.indexName);
  }

  async updateAlias(alias: string): Promise<boolean> {
    return this.accepted('FT.ALIASUPDATE', alias, this.indexName);
  }

  async deleteAlias(alias: string): Promise<boolean> {
    return this.accepted('FT.ALIASDEL', alias);
  }
}
