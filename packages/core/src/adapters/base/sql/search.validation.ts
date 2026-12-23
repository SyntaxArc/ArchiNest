import { InvalidArgumentError, OutOfRangeError } from '../../../models/errors/validation.errors.js';
import { FilterOperationType } from '../../../models/types/filter-operation.type.js';
import { maxPaginationItems } from './pagination.settings.js';
import type { Filter, Pagination } from './search.types.js';

const VALUELESS: ReadonlySet<FilterOperationType> = new Set([FilterOperationType.IsNull, FilterOperationType.IsNotNull]);
const LISTED: ReadonlySet<FilterOperationType> = new Set([FilterOperationType.InList, FilterOperationType.NotInList]);
const TEXTUAL: ReadonlySet<FilterOperationType> = new Set([
  FilterOperationType.Like,
  FilterOperationType.ILike,
  FilterOperationType.StartsWith,
  FilterOperationType.EndsWith,
  FilterOperationType.Contains,
]);

export function validateFilter(filter: Filter): void {
  const { field, operation, value } = filter;
  if (!Object.values(FilterOperationType).includes(operation)) {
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
