import { InvalidArgumentError } from '@archinest/core';

export enum FilterOperation {
  Equal = 'equal',
  NotEqual = 'not-equal',
  LessThan = 'less-than',
  LessThanOrEqual = 'less-than-or-equal',
  GreaterThan = 'greater-than',
  GreaterThanOrEqual = 'greater-than-or-equal',
  InList = 'in-list',
  NotInList = 'not-in-list',
  Like = 'like',
  ILike = 'ilike',
  StartsWith = 'starts-with',
  EndsWith = 'ends-with',
  Contains = 'contains',
  IsNull = 'is-null',
  IsNotNull = 'is-not-null',
}

export type SortOrder = 'asc' | 'desc';

export interface Filter {
  field: string;
  operation: FilterOperation;
  value?: unknown;
}

export interface Sort {
  field: string;
  order?: SortOrder;
}

export interface Pagination {
  page: number;
  pageSize: number;
}

export interface SearchOptions {
  filters?: readonly Filter[];
  sort?: Sort | readonly Sort[];
  pagination?: Pagination;
  withDeleted?: boolean;
  countThreshold?: number;
}

export interface SearchResult<T> {
  items: T[];
  total: number;
  totalEstimated: boolean;
}

export const DEFAULT_MAX_ITEMS = 10000;

const VALUELESS: ReadonlySet<FilterOperation> = new Set([FilterOperation.IsNull, FilterOperation.IsNotNull]);
const LISTED: ReadonlySet<FilterOperation> = new Set([FilterOperation.InList, FilterOperation.NotInList]);
const TEXTUAL: ReadonlySet<FilterOperation> = new Set([
  FilterOperation.Like,
  FilterOperation.ILike,
  FilterOperation.StartsWith,
  FilterOperation.EndsWith,
  FilterOperation.Contains,
]);

export function normalizeSort(sort: SearchOptions['sort']): Sort[] {
  if (sort === undefined) return [];
  return Array.isArray(sort) ? [...(sort as readonly Sort[])] : [sort as Sort];
}

export function validateFilter(filter: Filter): void {
  const { field, operation, value } = filter;
  if (!Object.values(FilterOperation).includes(operation)) {
    throw new InvalidArgumentError({ field, operation }, { message: `Unknown filter operation "${String(operation)}"` });
  }
  if (VALUELESS.has(operation)) return;
  if (LISTED.has(operation)) {
    if (!Array.isArray(value)) {
      throw new InvalidArgumentError({ field, operation }, { message: `Filter "${operation}" on "${field}" needs a list value` });
    }
    return;
  }
  if (value === undefined) {
    throw new InvalidArgumentError({ field, operation }, { message: `Filter "${operation}" on "${field}" needs a value` });
  }
  if (TEXTUAL.has(operation) && typeof value !== 'string') {
    throw new InvalidArgumentError({ field, operation }, { message: `Filter "${operation}" on "${field}" needs a string value` });
  }
}

export function validatePagination(pagination: Pagination, maxItems: number = DEFAULT_MAX_ITEMS): void {
  const { page, pageSize } = pagination;
  if (!Number.isInteger(page) || page < 1) {
    throw new InvalidArgumentError({ page }, { message: 'Page must be a positive integer' });
  }
  if (!Number.isInteger(pageSize) || pageSize < 1) {
    throw new InvalidArgumentError({ pageSize }, { message: 'Page size must be a positive integer' });
  }
  if (page * pageSize > maxItems) {
    throw new InvalidArgumentError({ page, pageSize, maxItems }, { message: `Page ${page} of size ${pageSize} goes beyond ${maxItems} items` });
  }
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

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
    case FilterOperation.Equal:
      return equals(actual, value);
    case FilterOperation.NotEqual:
      return !equals(actual, value);
    case FilterOperation.LessThan:
      return actual != null && compare(actual, value) < 0;
    case FilterOperation.LessThanOrEqual:
      return actual != null && compare(actual, value) <= 0;
    case FilterOperation.GreaterThan:
      return actual != null && compare(actual, value) > 0;
    case FilterOperation.GreaterThanOrEqual:
      return actual != null && compare(actual, value) >= 0;
    case FilterOperation.InList:
      return (value as unknown[]).some((item) => equals(actual, item));
    case FilterOperation.NotInList:
      return !(value as unknown[]).some((item) => equals(actual, item));
    case FilterOperation.IsNull:
      return actual === null || actual === undefined;
    case FilterOperation.IsNotNull:
      return actual !== null && actual !== undefined;
    default: {
      if (typeof actual !== 'string') return false;
      const needle = value as string;
      const insensitive = operation === FilterOperation.ILike || operation === FilterOperation.Contains;
      const haystack = insensitive ? actual.toLowerCase() : actual;
      const probe = insensitive ? needle.toLowerCase() : needle;
      if (operation === FilterOperation.StartsWith) return haystack.startsWith(probe);
      if (operation === FilterOperation.EndsWith) return haystack.endsWith(probe);
      return haystack.includes(probe);
    }
  }
}

export function sortRows<T extends Record<string, unknown>>(rows: T[], sorts: readonly Sort[]): T[] {
  if (sorts.length === 0) return rows;
  return [...rows].sort((left, right) => {
    for (const { field, order } of sorts) {
      const a = left[field];
      const b = right[field];
      if (a === b) continue;
      if (a == null) return order === 'desc' ? 1 : -1;
      if (b == null) return order === 'desc' ? -1 : 1;
      const result = compare(a, b);
      if (result !== 0) return order === 'desc' ? -result : result;
    }
    return 0;
  });
}
