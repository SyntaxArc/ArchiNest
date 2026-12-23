import { InvalidArgumentError } from '@archinest/core';
import type { KnnQueryDto, RangeQueryDto, SearchQueryDto, VectorQueryRuntimeDto } from '@archinest/core';
import type { CommandArgument } from './schema-arguments.js';
import { packVector } from './vectors.js';

const DIALECT = 2;

interface QueryParts {
  query: string;
  returnFields?: string[] | undefined;
  sortBy?: string | undefined;
  offset: number;
  limit: number;
  scorer?: string | undefined;
  params: Record<string, CommandArgument>;
}

const bare = (name: string): string => name.replace(/^@+/, '');

function runtimeParameters(runtime: VectorQueryRuntimeDto | undefined): Record<string, CommandArgument> {
  const entries: [string, CommandArgument | undefined][] = [
    ['EF_RUNTIME', runtime?.efRuntime],
    ['EPSILON', runtime?.epsilon],
    ['BATCH_SIZE', runtime?.batchSize],
    ['SEARCH_WINDOW_SIZE', runtime?.searchWindowSize],
    ['USE_SEARCH_HISTORY', runtime?.useSearchHistory],
    ['SEARCH_BUFFER_CAPACITY', runtime?.searchBufferCapacity],
  ];
  return Object.fromEntries(entries.filter((entry): entry is [string, CommandArgument] => entry[1] !== undefined));
}

function vectorAttributes(runtime: VectorQueryRuntimeDto | undefined, scoreField: string | undefined): string {
  const attributes: string[] = [];
  if (runtime?.shardKRatio !== undefined) attributes.push(`$SHARD_K_RATIO: ${runtime.shardKRatio}`);
  if (runtime?.efRuntime !== undefined) attributes.push('$EF_RUNTIME: $EF_RUNTIME');
  if (runtime?.epsilon !== undefined) attributes.push('$EPSILON: $EPSILON');
  if (runtime?.hybridPolicy !== undefined) attributes.push(`$HYBRID_POLICY: ${runtime.hybridPolicy}`);
  if (runtime?.batchSize !== undefined) attributes.push('$BATCH_SIZE: $BATCH_SIZE');
  if (runtime?.searchWindowSize !== undefined) attributes.push('$SEARCH_WINDOW_SIZE: $SEARCH_WINDOW_SIZE');
  if (runtime?.useSearchHistory !== undefined) attributes.push(`$USE_SEARCH_HISTORY: ${runtime.useSearchHistory}`);
  if (runtime?.searchBufferCapacity !== undefined) {
    attributes.push('$SEARCH_BUFFER_CAPACITY: $SEARCH_BUFFER_CAPACITY');
  }
  if (scoreField !== undefined) attributes.push(`$YIELD_DISTANCE_AS: ${scoreField}`);
  return attributes.length === 0 ? '' : `=>{${attributes.join(' ; ')}}`;
}

export function knnClause(knn: KnnQueryDto): string {
  const parts = [`KNN ${knn.k} @${bare(knn.vectorField)} $vec`];
  const { runtime } = knn;
  if (runtime === undefined) {
    parts.push(`AS ${knn.scoreField}`);
    return `[${parts.join(' ')}]`;
  }
  if (runtime.efRuntime !== undefined) parts.push('EF_RUNTIME $EF_RUNTIME');
  if (runtime.hybridPolicy !== undefined) parts.push(`HYBRID_POLICY ${runtime.hybridPolicy}`);
  if (runtime.batchSize !== undefined) parts.push('BATCH_SIZE $BATCH_SIZE');
  if (runtime.searchWindowSize !== undefined) parts.push('SEARCH_WINDOW_SIZE $SEARCH_WINDOW_SIZE');
  return `[${parts.join(' ')}]${vectorAttributes(runtime, knn.scoreField)}`;
}

export function rangeClause(range: RangeQueryDto): string {
  const field = `@${bare(range.vectorField)}`;
  return `${field}:[VECTOR_RANGE ${range.radius} $vec]${vectorAttributes(range.runtime, range.scoreField)}`;
}

function knnParts(query: SearchQueryDto, knn: KnnQueryDto): QueryParts {
  let prefix = knn.filterExpr ? `(${knn.filterExpr})` : '*';
  if (query.isHybrid) prefix = knn.filterExpr ? `(${query.query}) (${knn.filterExpr})` : `(${query.query})`;
  return {
    query: `${prefix}=>${knnClause(knn)}`,
    returnFields: knn.returnFields,
    sortBy: knn.scoreField,
    offset: 0,
    limit: knn.k,
    scorer: query.isHybrid ? query.textScorer : undefined,
    params: { vec: packVector(knn.vector), ...runtimeParameters(knn.runtime) },
  };
}

function rangeParts(query: SearchQueryDto, range: RangeQueryDto): QueryParts {
  const clause = rangeClause(range);
  const joiner = range.filterMode === 'or' ? ' | ' : ' ';
  return {
    query: range.filterExpr ? `(${range.filterExpr})${joiner}${clause}` : clause,
    returnFields: range.returnFields ?? query.returnFields,
    sortBy: range.scoreField,
    offset: query.offset,
    limit: query.limit,
    params: { vec: packVector(range.vector), ...runtimeParameters(range.runtime) },
  };
}

function textParts(query: SearchQueryDto): QueryParts {
  return {
    query: query.query,
    returnFields: query.returnFields,
    offset: query.offset,
    limit: query.limit,
    scorer: query.textScorer,
    params: {},
  };
}

function partsOf(query: SearchQueryDto): QueryParts {
  if (query.isHybrid) {
    if (query.knn === undefined) throw new InvalidArgumentError({ argumentName: 'knn' });
    return knnParts(query, query.knn);
  }
  if (query.range !== undefined) return rangeParts(query, query.range);
  return query.knn === undefined ? textParts(query) : knnParts(query, query.knn);
}

export function searchArguments(indexName: string, query: SearchQueryDto): CommandArgument[] {
  const parts = partsOf(query);
  const args: CommandArgument[] = [indexName, parts.query];
  if (parts.returnFields !== undefined && parts.returnFields.length > 0) {
    args.push('RETURN', parts.returnFields.length, ...parts.returnFields.map(bare));
  }
  if (parts.scorer !== undefined && parts.scorer !== '') args.push('SCORER', parts.scorer);
  if (parts.sortBy !== undefined) args.push('SORTBY', parts.sortBy, 'ASC');
  args.push('LIMIT', parts.offset, parts.limit);
  const params = Object.entries(parts.params);
  if (params.length > 0) args.push('PARAMS', params.length * 2, ...params.flat());
  args.push('DIALECT', DIALECT);
  return args;
}
