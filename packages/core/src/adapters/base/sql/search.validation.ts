import { InvalidArgumentError, OutOfRangeError } from '../../../models/errors/validation.errors.js';
import { FilterOperationType } from '../../../models/types/filter-operation.type.js';
import { SortOrderType } from '../../../models/types/sort-order.type.js';
import { maxPaginationItems } from './pagination.settings.js';
import type { Filter, Pagination, Sort } from './search.types.js';

const VALUELESS: ReadonlySet<FilterOperationType> = new Set([FilterOperationType.IsNull, FilterOperationType.IsNotNull]);
const LISTED: ReadonlySet<FilterOperationType> = new Set([FilterOperationType.InList, FilterOperationType.NotInList]);
const TEXTUAL: ReadonlySet<FilterOperationType> = new Set([
  FilterOperationType.Like,
  FilterOperationType.ILike,
  FilterOperationType.StartsWith,
  FilterOperationType.EndsWith,
  FilterOperationType.Contains,
]);

export const DEFAULT_SORT: Readonly<Sort> = { column: 'createdAt', order: SortOrderType.Descending };

export function isIgnoredFilter(filter: Filter): boolean {
  return !VALUELESS.has(filter.operation) && (filter.value === null || filter.value === undefined);
}

export function likeText(value: unknown): string {
  return value instanceof Date ? value.toISOString().replace('T', ' ').slice(0, 19) : String(value);
}

export function sortDirection(sort: Sort): 'asc' | 'desc' {
  if (sort.order === undefined || sort.order === SortOrderType.Ascending) return 'asc';
  if (sort.order === SortOrderType.Descending) return 'desc';
  throw new InvalidArgumentError({ column: sort.column, order: sort.order }, { message: `Unknown sort order "${String(sort.order)}"` });
}

function isLikeValue(value: unknown): boolean {
  if (value instanceof Date) return !Number.isNaN(value.getTime());
  return ['string', 'number', 'bigint'].includes(typeof value);
}

export function validateFilter(filter: Filter): void {
  const { field, operation, value } = filter;
  if (!Object.values(FilterOperationType).includes(operation)) {
    throw new InvalidArgumentError({ field, operation }, { message: `Unknown filter operation "${String(operation)}"` });
  }
  if (VALUELESS.has(operation) || isIgnoredFilter(filter)) return;
  if (LISTED.has(operation)) {
    if (!Array.isArray(value)) {
      throw new InvalidArgumentError({ field, operation }, { message: `Filter "${operation}" on "${field}" needs a list value` });
    }
    return;
  }
  if (TEXTUAL.has(operation) && !isLikeValue(value)) {
    throw new InvalidArgumentError(
      { field, operation },
      { message: `Filter "${operation}" on "${field}" needs a text, number or date value` },
    );
  }
}

export function validatePagination(pagination: Pagination, maxItems: number = maxPaginationItems()): void {
  const { page, pageSize } = pagination;
  if (!Number.isInteger(page) || page < 1) {
    throw new InvalidArgumentError({ page }, { message: 'Page must be a positive integer' });
  }
  if (!Number.isInteger(pageSize) || pageSize < 1) {
    throw new InvalidArgumentError({ pageSize }, { message: 'Page size must be a positive integer' });
  }
  if (page * pageSize > maxItems) {
    throw new OutOfRangeError({ page, pageSize, maxItems }, { message: `Page ${page} of size ${pageSize} goes beyond ${maxItems} items` });
  }
}

export function paginationOffset(pagination: Pagination): number {
  return (pagination.page - 1) * pagination.pageSize;
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}
