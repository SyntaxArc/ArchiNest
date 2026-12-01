import { FilterOperationType } from '../../../models/types/filter-operation.type.js';
import { SortOrderType } from '../../../models/types/sort-order.type.js';
import { DEFAULT_MAX_ITEMS } from './search.types.js';
import type { Filter, SearchQuery, SearchResult, Sort } from './search.types.js';
import { paginationOffset, validateFilter, validatePagination } from './search.validation.js';

function compare(left: unknown, right: unknown): number {
  const a = left instanceof Date ? left.getTime() : (left as number | string | bigint);
  const b = right instanceof Date ? right.getTime() : (right as number | string | bigint);
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function equals(left: unknown, right: unknown): boolean {
  if (left instanceof Date && right instanceof Date) return left.getTime() === right.getTime();
  return left === right;
}

export function matchesFilter(row: Record<string, unknown>, filter: Filter): boolean {
  validateFilter(filter);
  const actual = row[filter.field];
  const { operation, value } = filter;
  switch (operation) {
    case FilterOperationType.Equal:
      return equals(actual, value);
    case FilterOperationType.NotEqual:
      return !equals(actual, value);
    case FilterOperationType.LessThan:
      return actual != null && compare(actual, value) < 0;
    case FilterOperationType.LessThanOrEqual:
      return actual != null && compare(actual, value) <= 0;
    case FilterOperationType.GreaterThan:
      return actual != null && compare(actual, value) > 0;
    case FilterOperationType.GreaterThanOrEqual:
      return actual != null && compare(actual, value) >= 0;
    case FilterOperationType.InList:
      return (value as unknown[]).some((item) => equals(actual, item));
    case FilterOperationType.NotInList:
      return !(value as unknown[]).some((item) => equals(actual, item));
    case FilterOperationType.IsNull:
      return actual === null || actual === undefined;
    case FilterOperationType.IsNotNull:
      return actual !== null && actual !== undefined;
    default: {
      if (typeof actual !== 'string') return false;
      const needle = value as string;
      const insensitive = operation === FilterOperationType.ILike || operation === FilterOperationType.Contains;
      const haystack = insensitive ? actual.toLowerCase() : actual;
      const probe = insensitive ? needle.toLowerCase() : needle;
      if (operation === FilterOperationType.StartsWith) return haystack.startsWith(probe);
      if (operation === FilterOperationType.EndsWith) return haystack.endsWith(probe);
      return haystack.includes(probe);
    }
  }
}

export function sortRows<T extends Record<string, unknown>>(rows: T[], sorts: readonly Sort[]): T[] {
  if (sorts.length === 0) return rows;
  return [...rows].sort((left, right) => {
    for (const { column, order } of sorts) {
      const a = left[column];
      const b = right[column];
      if (a === b) continue;
      const descending = order === SortOrderType.Descending;
      if (a == null) return descending ? 1 : -1;
      if (b == null) return descending ? -1 : 1;
      const result = compare(a, b);
      if (result !== 0) return descending ? -result : result;
    }
    return 0;
  });
}

export interface InMemorySearchOptions {
  maxItems?: number;
}

export function searchInMemory<T extends Record<string, unknown>>(
  rows: readonly T[],
  query: SearchQuery = {},
  options: InMemorySearchOptions = {},
): SearchResult<T> {
  const filters = query.filters ?? [];
  filters.forEach(validateFilter);
  const filtered = rows.filter((row) => filters.every((filter) => matchesFilter(row, filter)));
  const sorted = sortRows(filtered, query.sort ?? []);
  const { pagination } = query;
  if (pagination === undefined) return { items: [...sorted], totalCount: sorted.length, totalCountEstimated: false };
  validatePagination(pagination, options.maxItems ?? DEFAULT_MAX_ITEMS);
  const offset = paginationOffset(pagination);
  return {
    items: sorted.slice(offset, offset + pagination.pageSize),
    totalCount: sorted.length,
    totalCountEstimated: false,
  };
}
