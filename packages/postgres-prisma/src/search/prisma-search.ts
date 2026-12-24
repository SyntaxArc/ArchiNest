import {
  BaseConfig,
  CountCache,
  DEFAULT_SORT,
  FilterOperationType,
  InvalidArgumentError,
  countRows,
  escapeLike,
  isIgnoredFilter,
  likeText,
  paginationOffset,
  runtimeSettings,
  sortDirection,
  stableStringify,
  validateFilter,
  validatePagination,
} from '@archinest/core';
import type { Filter, PostgresConfigSection, SearchQuery, SearchResult, SearchTotal, Sort } from '@archinest/core';
import { isPrismaError, mapPrismaError } from '../adapters/prisma-error.mapper.js';

export interface PrismaDelegateLike {
  readonly fields?: object;
  readonly $name?: string;
  findMany(args: object): Promise<unknown[]>;
  count(args: object): Promise<number>;
}

export interface PrismaSearchOptions {
  where?: object;
  maxItems?: number;
  fallbackSortColumn?: string;
  countThreshold?: number;
  estimate?: () => Promise<number | null>;
  countCache?: { cache: CountCache; model?: string } | false;
}

const RESERVED_FIELDS: ReadonlySet<string> = new Set(['AND', 'OR', 'NOT']);
const DEFAULT_FALLBACK_COLUMN = 'uuid';

const globalCaches = new WeakMap<PostgresConfigSection, CountCache>();

const COMPARISONS: Readonly<Partial<Record<FilterOperationType, string>>> = {
  [FilterOperationType.LessThan]: 'lt',
  [FilterOperationType.LessThanOrEqual]: 'lte',
  [FilterOperationType.GreaterThan]: 'gt',
  [FilterOperationType.GreaterThanOrEqual]: 'gte',
};

function isPlainObject(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === Object.prototype || prototype === null;
}

function scalar(filter: Filter, value: unknown): unknown {
  if (isPlainObject(value)) {
    throw new InvalidArgumentError({ field: filter.field, operation: filter.operation }, { message: `Filter "${filter.operation}" on "${filter.field}" needs a plain value` });
  }
  return value;
}

function condition(filter: Filter): unknown {
  const { operation, value } = filter;
  const comparison = COMPARISONS[operation];
  if (comparison !== undefined) return { [comparison]: scalar(filter, value) };
  switch (operation) {
    case FilterOperationType.Equal:
      return scalar(filter, value);
    case FilterOperationType.NotEqual:
      return { not: scalar(filter, value) };
    case FilterOperationType.InList:
      return { in: (value as unknown[]).map((item) => scalar(filter, item)) };
    case FilterOperationType.NotInList:
      return { notIn: (value as unknown[]).map((item) => scalar(filter, item)) };
    case FilterOperationType.IsNull:
      return null;
    case FilterOperationType.IsNotNull:
      return { not: null };
    case FilterOperationType.Like:
    case FilterOperationType.Contains:
      return { contains: escapeLike(likeText(value)) };
    case FilterOperationType.ILike:
      return { contains: escapeLike(likeText(value)), mode: 'insensitive' };
    case FilterOperationType.StartsWith:
      return { startsWith: escapeLike(likeText(value)) };
    default:
      return { endsWith: escapeLike(likeText(value)) };
  }
}

function clause(filter: Filter): object[] {
  validateFilter(filter);
  if (RESERVED_FIELDS.has(filter.field)) {
    throw new InvalidArgumentError({ field: filter.field }, { message: `Unknown field "${filter.field}"` });
  }
  return isIgnoredFilter(filter) ? [] : [{ [filter.field]: condition(filter) }];
}

function buildWhere(filters: readonly Filter[], extra: object | undefined): object {
  const parts = [...filters.flatMap(clause), ...(extra === undefined ? [] : [extra])];
  if (parts.length === 0) return {};
  return parts.length === 1 ? (parts[0] as object) : { AND: parts };
}

function orderTerm(sort: Sort): object {
  const [first = '', ...path] = sort.column.split('.').reverse();
  return path.reduce<object>((term, relation) => ({ [relation]: term }), { [first]: sortDirection(sort) });
}

function defaultOrder(delegate: PrismaDelegateLike, paginated: boolean, fallbackColumn: string | undefined): object[] {
  const { fields } = delegate;
  if (fallbackColumn === undefined && fields !== undefined && DEFAULT_SORT.column in fields) {
    const tieBreaker = paginated && DEFAULT_FALLBACK_COLUMN in fields;
    return [orderTerm(DEFAULT_SORT), ...(tieBreaker ? [{ [DEFAULT_FALLBACK_COLUMN]: 'asc' }] : [])];
  }
  return paginated ? [{ [fallbackColumn ?? DEFAULT_FALLBACK_COLUMN]: 'asc' }] : [];
}

function globalPostgres(): PostgresConfigSection | undefined {
  const settings = runtimeSettings();
  return settings instanceof BaseConfig ? settings.POSTGRES : undefined;
}

function globalCountCache(section: PostgresConfigSection | undefined): { cache: CountCache; model?: string } | undefined {
  if (section === undefined || !section.COUNT_CACHE.IS_ENABLED) return undefined;
  let cache = globalCaches.get(section);
  if (cache === undefined) {
    cache = new CountCache({ maxSize: section.COUNT_CACHE.MAX_SIZE, ttlSeconds: section.COUNT_CACHE.TTL_SECONDS });
    globalCaches.set(section, cache);
  }
  return { cache };
}

async function totalFor(
  delegate: PrismaDelegateLike,
  where: object,
  query: SearchQuery,
  pageLength: number,
  options: PrismaSearchOptions,
): Promise<SearchTotal> {
  const { pagination } = query;
  if (pagination === undefined) return { totalCount: pageLength, estimated: false };
  if (pagination.page === 1 && pageLength < pagination.pageSize) return { totalCount: pageLength, estimated: false };
  const section = globalPostgres();
  const countThreshold = options.countThreshold ?? section?.COUNT_THRESHOLD;
  const countCache = options.countCache === false ? undefined : (options.countCache ?? globalCountCache(section));
  const model: string | undefined = countCache?.model ?? delegate.$name;
  const { estimate } = options;
  const count = (): Promise<SearchTotal> =>
    countRows(
      {
        exact: () => delegate.count({ where }),
        bounded: (take) => delegate.count({ where, take }),
        ...(estimate === undefined ? {} : { estimate }),
      },
      countThreshold,
    );
  if (countCache === undefined || model === undefined) return count();
  return countCache.cache.total(stableStringify([model, where, countThreshold ?? null]), count);
}

export async function searchPrisma<T>(
  delegate: PrismaDelegateLike,
  query: SearchQuery = {},
  options: PrismaSearchOptions = {},
): Promise<SearchResult<T>> {
  const { pagination } = query;
  if (pagination !== undefined) validatePagination(pagination, options.maxItems);
  const where = buildWhere(query.filters ?? [], options.where);
  const sorts = query.sort ?? [];
  const orderBy =
    sorts.length > 0 ? sorts.map(orderTerm) : defaultOrder(delegate, pagination !== undefined, options.fallbackSortColumn);
  const args: Record<string, unknown> = { where };
  if (orderBy.length > 0) args['orderBy'] = orderBy;
  if (pagination !== undefined) {
    args['skip'] = paginationOffset(pagination);
    args['take'] = pagination.pageSize;
  }
  try {
    const items = (await delegate.findMany(args)) as T[];
    const { totalCount, estimated } = await totalFor(delegate, where, query, items.length, options);
    return { items, totalCount, totalCountEstimated: estimated };
  } catch (error) {
    throw isPrismaError(error) ? mapPrismaError(error) : error;
  }
}
