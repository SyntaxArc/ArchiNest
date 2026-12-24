import { describe, expect, it } from 'vitest';
import { InvalidArgumentError, OutOfRangeError } from '../../../models/errors/validation.errors.js';
import { FilterOperationType as Op } from '../../../models/types/filter-operation.type.js';
import { SortOrderType } from '../../../models/types/sort-order.type.js';
import { matchesFilter, searchInMemory, sortRows } from './in-memory-search.js';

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
    [{ field: 'name', operation: Op.Contains, value: 'Ali' }, true],
    [{ field: 'name', operation: Op.Contains, value: 'ALI' }, false],
    [{ field: 'name', operation: Op.Equal, value: null }, true],
    [{ field: 'age', operation: Op.LessThan, value: undefined }, true],
    [{ field: 'name', operation: Op.InList, value: null }, true],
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

describe('sortRows', () => {
  it('sorts by several keys with nulls first ascending', () => {
    const rows = [
      { a: 2, b: 'x' },
      { a: 1, b: 'y' },
      { a: 1, b: 'z' },
      { a: null, b: 'w' },
    ];

    const sorted = sortRows(rows, [
      { column: 'a', order: SortOrderType.Ascending },
      { column: 'b', order: SortOrderType.Descending },
    ]);

    expect(sorted.map((row) => row.b)).toEqual(['w', 'z', 'y', 'x']);
    expect(sortRows(rows, [])).toBe(rows);
  });

  it('puts nulls last when descending and sorts ascending by default', () => {
    const rows = [{ a: null }, { a: 2 }, { a: 1 }];

    expect(sortRows(rows, [{ column: 'a', order: SortOrderType.Descending }]).map((row) => row.a)).toEqual([2, 1, null]);
    expect(sortRows(rows, [{ column: 'a' }]).map((row) => row.a)).toEqual([null, 1, 2]);
  });
});

describe('searchInMemory', () => {
  const rows = Array.from({ length: 12 }, (_, index) => ({ name: `n${index}`, rank: index }));

  it('returns every row without a query', () => {
    const result = searchInMemory(rows);

    expect(result.items).toEqual(rows);
    expect(result.items).not.toBe(rows);
    expect(result).toMatchObject({ totalCount: 12, totalCountEstimated: false });
  });

  it('filters, sorts and paginates, counting before the page is cut', () => {
    const result = searchInMemory(rows, {
      filters: [{ field: 'rank', operation: Op.GreaterThanOrEqual, value: 2 }],
      sort: [{ column: 'rank', order: SortOrderType.Descending }],
      pagination: { page: 2, pageSize: 4 },
    });

    expect(result.items.map((row) => row.rank)).toEqual([7, 6, 5, 4]);
    expect(result).toMatchObject({ totalCount: 10, totalCountEstimated: false });
  });

  it('lists the newest rows first when no sort is given', () => {
    const dated = [1, 3, 2].map((day) => ({ day, createdAt: new Date(2026, 0, day) }));

    expect(searchInMemory(dated).items.map((row) => row.day)).toEqual([3, 2, 1]);
  });

  it('sorts by a column of a related row', () => {
    const nested = [{ author: { email: 'b' } }, { author: { email: 'a' } }];

    expect(searchInMemory(nested, { sort: [{ column: 'author.email' }] }).items.map((row) => row.author.email)).toEqual(['a', 'b']);
  });

  it('returns an empty page past the end', () => {
    const result = searchInMemory(rows, { pagination: { page: 5, pageSize: 10 } });

    expect(result.items).toEqual([]);
    expect(result.totalCount).toBe(12);
  });

  it('validates filters even when there are no rows', () => {
    expect(() => searchInMemory([], { filters: [{ field: 'a', operation: Op.InList, value: 1 }] })).toThrow(InvalidArgumentError);
  });

  it('rejects invalid pagination and honours maxItems', () => {
    expect(() => searchInMemory(rows, { pagination: { page: 0, pageSize: 1 } })).toThrow(InvalidArgumentError);
    expect(() => searchInMemory(rows, { pagination: { page: 3, pageSize: 5 } }, { maxItems: 10 })).toThrow(OutOfRangeError);
    expect(() => searchInMemory(rows, { pagination: { page: 3, pageSize: 5 } }, { maxItems: 15 })).not.toThrow();
  });
});
