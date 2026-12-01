import { describe, expect, it } from 'vitest';
import { InvalidArgumentError, OutOfRangeError } from '../../../models/errors/validation.errors.js';
import { FilterOperationType as Op } from '../../../models/types/filter-operation.type.js';
import { escapeLike, paginationOffset, validateFilter, validatePagination } from './search.validation.js';

describe('validateFilter', () => {
  it('requires a list for list operations', () => {
    expect(() => validateFilter({ field: 'a', operation: Op.InList, value: 1 })).toThrow(InvalidArgumentError);
    expect(() => validateFilter({ field: 'a', operation: Op.NotInList, value: [1] })).not.toThrow();
  });

  it('requires a value except for null checks', () => {
    expect(() => validateFilter({ field: 'a', operation: Op.Equal })).toThrow(/needs a value/);
    expect(() => validateFilter({ field: 'a', operation: Op.IsNull })).not.toThrow();
    expect(() => validateFilter({ field: 'a', operation: Op.IsNotNull })).not.toThrow();
  });

  it('requires a string for text operations', () => {
    expect(() => validateFilter({ field: 'a', operation: Op.Contains, value: 3 })).toThrow(/string/);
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
