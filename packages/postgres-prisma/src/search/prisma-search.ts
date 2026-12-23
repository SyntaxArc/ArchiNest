import {
  DEFAULT_MAX_ITEMS,
  FilterOperationType,
  InvalidArgumentError,
  SortOrderType,
  countRows,
  escapeLike,
  paginationOffset,
  stableStringify,
  validateFilter,
  validatePagination,
} from '@archinest/core';
import type { CountCache, Filter, SearchQuery, SearchResult, SearchTotal, Sort } from '@archinest/core';
import { isPrismaError, mapPrismaError } from '../adapters/prisma-error.mapper.js';

export interface PrismaDelegateLike {
  findMany(args: object): Promise<unknown[]>;
  count(args: object): Promise<number>;
}

export interface PrismaSearchOptions {
  where?: object;
  maxItems?: number;
  fallbackSortColumn?: string;
  countThreshold?: number;
  estimate?: () => Promise<number | null>;
  countCache?: { cache: CountCache; model: string };
}

const RESERVED_FIELDS: ReadonlySet<string> = new Set(['AND', 'OR', 'NOT']);
const DEFAULT_FALLBACK_COLUMN = 'uuid';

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
      return { contains: escapeLike(value as string) };
    case FilterOperationType.ILike:
    case FilterOperationType.Contains:
      return { contains: escapeLike(value as string), mode: 'insensitive' };
    case FilterOperationType.StartsWith:
      return { startsWith: escapeLike(value as string) };
    default:
      return { endsWith: escapeLike(value as string) };
  }
}

function clause(filter: Filter): object {
  validateFilter(filter);
  if (RESERVED_FIELDS.has(filter.field)) {
    throw new InvalidArgumentError({ field: filter.field }, { message: `Unknown field "${filter.field}"` });
  }
  return { [filter.field]: condition(filter) };
}

function buildWhere(filters: readonly Filter[], extra: object | undefined): object {
  const parts = [...filters.map(clause), ...(extra === undefined ? [] : [extra])];
  if (parts.length === 0) return {};
  return parts.length === 1 ? (parts[0] as object) : { AND: parts };
}

function buildOrderBy(sorts: readonly Sort[], paginated: boolean, fallbackColumn: string): object[] {
  if (sorts.length === 0) return paginated ? [{ [fallbackColumn]: 'asc' }] : [];
  return sorts.map((sort) => ({ [sort.column]: sort.order === SortOrderType.Descending ? 'desc' : 'asc' }));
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
  const { countThreshold, countCache, estimate } = options;
  const count = (): Promise<SearchTotal> =>
    countRows(
      {
        exact: () => delegate.count({ where }),
        bounded: (take) => delegate.count({ where, take }),
        ...(estimate === undefined ? {} : { estimate }),
      },
      countThreshold,
    );
  if (countCache === undefined) return count();
  return countCache.cache.total(stableStringify([countCache.model, where, countThreshold ?? null]), count);
}

export async function searchPrisma<T>(
  delegate: PrismaDelegateLike,
  query: SearchQuery = {},
  options: PrismaSearchOptions = {},
): Promise<SearchResult<T>> {
  const { pagination } = query;
  if (pagination !== undefined) validatePagination(pagination, options.maxItems ?? DEFAULT_MAX_ITEMS);
  const where = buildWhere(query.filters ?? [], options.where);
  const orderBy = buildOrderBy(query.sort ?? [], pagination !== undefined, options.fallbackSortColumn ?? DEFAULT_FALLBACK_COLUMN);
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
