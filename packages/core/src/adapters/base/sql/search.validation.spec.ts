import { describe, expect, it } from 'vitest';
import { InvalidArgumentError, OutOfRangeError } from '../../../models/errors/validation.errors.js';
import { FilterOperationType as Op } from '../../../models/types/filter-operation.type.js';
import { SortOrderType } from '../../../models/types/sort-order.type.js';
import {
  escapeLike,
  isIgnoredFilter,
  likeText,
  paginationOffset,
  sortDirection,
  validateFilter,
  validatePagination,
} from './search.validation.js';

describe('validateFilter', () => {
  it('requires a list for list operations', () => {
    expect(() => validateFilter({ field: 'a', operation: Op.InList, value: 1 })).toThrow(InvalidArgumentError);
    expect(() => validateFilter({ field: 'a', operation: Op.NotInList, value: [1] })).not.toThrow();
  });

  it('accepts a missing value, because such a filter is skipped', () => {
    expect(() => validateFilter({ field: 'a', operation: Op.Equal })).not.toThrow();
    expect(() => validateFilter({ field: 'a', operation: Op.InList, value: null })).not.toThrow();
    expect(isIgnoredFilter({ field: 'a', operation: Op.Contains, value: null })).toBe(true);
    expect(isIgnoredFilter({ field: 'a', operation: Op.IsNull })).toBe(false);
    expect(isIgnoredFilter({ field: 'a', operation: Op.Equal, value: 0 })).toBe(false);
  });

  it('takes text, numbers and dates for text operations', () => {
    expect(() => validateFilter({ field: 'a', operation: Op.Contains, value: 3 })).not.toThrow();
    expect(() => validateFilter({ field: 'a', operation: Op.Like, value: new Date() })).not.toThrow();
    expect(() => validateFilter({ field: 'a', operation: Op.Like, value: {} })).toThrow(InvalidArgumentError);
    expect(likeText(new Date('2026-01-02T03:04:05.000Z'))).toBe('2026-01-02 03:04:05');
    expect(likeText(42)).toBe('42');
  });

  it('refuses an unknown sort order', () => {
    expect(sortDirection({ column: 'a' })).toBe('asc');
    expect(sortDirection({ column: 'a', order: SortOrderType.Descending })).toBe('desc');
    expect(() => sortDirection({ column: 'a', order: 'DOWN' as SortOrderType })).toThrow(InvalidArgumentError);
  });

  it('rejects unknown operations', () => {
    expect(() => validateFilter({ field: 'a', operation: 'nope' as Op })).toThrow(/Unknown filter operation/);
  });
});

describe('validatePagination', () => {
  it('accepts a normal page', () => {
    expect(() => validatePagination({ page: 2, pageSize: 20 })).not.toThrow();
  });

  it.each([
    [{ page: 0, pageSize: 10 }],
    [{ page: 1.5, pageSize: 10 }],
    [{ page: 1, pageSize: 0 }],
    [{ page: 1, pageSize: -3 }],
  ])('rejects %j', (pagination) => {
    expect(() => validatePagination(pagination)).toThrow(InvalidArgumentError);
  });

  it('rejects pages beyond the maximum number of items with an OutOfRangeError', () => {
    expect(() => validatePagination({ page: 101, pageSize: 100 })).toThrow(/beyond 10000/);
    expect(() => validatePagination({ page: 101, pageSize: 100 })).toThrow(OutOfRangeError);
    expect(() => validatePagination({ page: 101, pageSize: 100 }, 20000)).not.toThrow();
  });

  it('keeps the other failures as plain InvalidArgumentError', () => {
    expect(() => validatePagination({ page: 0, pageSize: 10 })).not.toThrow(OutOfRangeError);
  });
});

describe('paginationOffset', () => {
  it('skips the pages before the requested one', () => {
    expect(paginationOffset({ page: 1, pageSize: 10 })).toBe(0);
    expect(paginationOffset({ page: 3, pageSize: 20 })).toBe(40);
  });
});

describe('escapeLike', () => {
  it('escapes wildcard characters', () => {
    expect(escapeLike('50%_off\\')).toBe('50\\%\\_off\\\\');
  });
});
