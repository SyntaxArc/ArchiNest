import { FilterOperationType } from '../../../models/types/filter-operation.type.js';
import type { Filter, SearchQuery, SearchResult, Sort } from './search.types.js';
import {
  DEFAULT_SORT,
  isIgnoredFilter,
  likeText,
  paginationOffset,
  sortDirection,
  validateFilter,
  validatePagination,
} from './search.validation.js';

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
  if (isIgnoredFilter(filter)) return true;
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
      const needle = likeText(value);
      const insensitive = operation === FilterOperationType.ILike;
      const haystack = insensitive ? actual.toLowerCase() : actual;
      const probe = insensitive ? needle.toLowerCase() : needle;
      if (operation === FilterOperationType.StartsWith) return haystack.startsWith(probe);
      if (operation === FilterOperationType.EndsWith) return haystack.endsWith(probe);
      return haystack.includes(probe);
    }
  }
}

function valueAt(row: Record<string, unknown>, column: string): unknown {
  if (column in row) return row[column];
  return column.split('.').reduce<unknown>((value, key) => (value as Record<string, unknown> | null | undefined)?.[key], row);
}

export function sortRows<T extends Record<string, unknown>>(rows: T[], sorts: readonly Sort[]): T[] {
  if (sorts.length === 0) return rows;
  const columns = sorts.map((sort) => ({ column: sort.column, descending: sortDirection(sort) === 'desc' }));
  return [...rows].sort((left, right) => {
    for (const { column, descending } of columns) {
      const a = valueAt(left, column);
      const b = valueAt(right, column);
      if (a === b) continue;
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
  const sorted = sortRows(filtered, query.sort?.length ? query.sort : [DEFAULT_SORT]);
  const { pagination } = query;
  if (pagination === undefined) return { items: [...sorted], totalCount: sorted.length, totalCountEstimated: false };
  validatePagination(pagination, options.maxItems);
  const offset = paginationOffset(pagination);
  return {
    items: sorted.slice(offset, offset + pagination.pageSize),
    totalCount: sorted.length,
    totalCountEstimated: false,
  };
}
