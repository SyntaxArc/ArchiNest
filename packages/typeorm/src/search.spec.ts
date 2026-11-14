import { InvalidArgumentError } from '@archinest/core';
import { describe, expect, it } from 'vitest';
import {
  FilterOperation as Op,
  escapeLike,
  matchesFilter,
  normalizeSort,
  sortRows,
  validateFilter,
  validatePagination,
} from './search.js';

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

  it('rejects pages beyond the maximum number of items', () => {
    expect(() => validatePagination({ page: 101, pageSize: 100 })).toThrow(/beyond 10000/);
    expect(() => validatePagination({ page: 101, pageSize: 100 }, 20000)).not.toThrow();
  });
});

describe('escapeLike', () => {
  it('escapes wildcard characters', () => {
    expect(escapeLike('50%_off\\')).toBe('50\\%\\_off\\\\');
  });
});

describe('matchesFilter', () => {
  const row = { name: 'Alice', age: 30, deleted: null, born: new Date('2000-01-01') };

  it.each([
    [{ field: 'name', operation: Op.Equal, value: 'Alice' }, true],
    [{ field: 'name', operation: Op.NotEqual, value: 'Alice' }, false],
    [{ field: 'age', operation: Op.LessThan, value: 31 }, true],
    [{ field: 'age', operation: Op.LessThanOrEqual, value: 30 }, true],
    [{ field: 'age', operation: Op.GreaterThan, value: 30 }, false],
    [{ field: 'age', operation: Op.GreaterThanOrEqual, value: 30 }, true],
    [{ field: 'age', operation: Op.InList, value: [1, 30] }, true],
    [{ field: 'age', operation: Op.NotInList, value: [30] }, false],
    [{ field: 'name', operation: Op.Like, value: 'lic' }, true],
    [{ field: 'name', operation: Op.Like, value: 'LIC' }, false],
    [{ field: 'name', operation: Op.ILike, value: 'LIC' }, true],
    [{ field: 'name', operation: Op.Contains, value: 'ALI' }, true],
    [{ field: 'name', operation: Op.StartsWith, value: 'Al' }, true],
    [{ field: 'name', operation: Op.StartsWith, value: 'ce' }, false],
    [{ field: 'name', operation: Op.EndsWith, value: 'ce' }, true],
    [{ field: 'deleted', operation: Op.IsNull }, true],
    [{ field: 'name', operation: Op.IsNotNull }, true],
    [{ field: 'born', operation: Op.Equal, value: new Date('2000-01-01') }, true],
    [{ field: 'born', operation: Op.LessThan, value: new Date('2001-01-01') }, true],
    [{ field: 'missing', operation: Op.LessThan, value: 1 }, false],
    [{ field: 'age', operation: Op.Contains, value: '3' }, false],
  ])('evaluates %j', (filter, expected) => {
    expect(matchesFilter(row, filter)).toBe(expected);
  });
});

describe('sorting', () => {
  it('normalizes a single sort, a list and nothing', () => {
    expect(normalizeSort(undefined)).toEqual([]);
    expect(normalizeSort({ field: 'a' })).toEqual([{ field: 'a' }]);
    expect(normalizeSort([{ field: 'a' }, { field: 'b', order: 'desc' }])).toHaveLength(2);
  });

  it('sorts by several keys with nulls first ascending', () => {
    const rows = [
      { a: 2, b: 'x' },
      { a: 1, b: 'y' },
      { a: 1, b: 'z' },
      { a: null, b: 'w' },
    ];

    const sorted = sortRows(rows, [
      { field: 'a', order: 'asc' },
      { field: 'b', order: 'desc' },
    ]);

    expect(sorted.map((row) => row.b)).toEqual(['w', 'z', 'y', 'x']);
    expect(sortRows(rows, [])).toBe(rows);
  });
});
