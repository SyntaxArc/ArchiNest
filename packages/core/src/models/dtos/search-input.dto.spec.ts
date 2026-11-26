import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { InvalidArgumentError, OutOfRangeError } from '../errors/validation.errors.js';
import { FilterOperationType } from '../types/filter-operation.type.js';
import { SortOrderType } from '../types/sort-order.type.js';
import { FilterDto } from './filter.dto.js';
import { PaginationDto } from './pagination.dto.js';
import { SearchInputDto } from './search-input.dto.js';
import { SortDto } from './sort.dto.js';

describe('SearchInputDto', () => {
  it('is valid empty, with nothing defaulted', () => {
    const dto = SearchInputDto.validate({});

    expect(dto.filters).toBeUndefined();
    expect(dto.sort).toBeUndefined();
    expect(dto.pagination).toBeUndefined();
  });

  it('builds nested DTO instances with their defaults', () => {
    const dto = SearchInputDto.validate({
      filters: [{ field: 'rank', operation: 'less-than', value: 5 }],
      sort: [{ column: 'rank' }],
      pagination: { page: 2 },
    });

    expect(dto.filters?.[0]).toBeInstanceOf(FilterDto);
    expect(dto.filters?.[0]).toMatchObject({ operation: FilterOperationType.LessThan });
    expect(dto.sort?.[0]).toBeInstanceOf(SortDto);
    expect(dto.sort?.[0]).toMatchObject({ column: 'rank', order: SortOrderType.Descending });
    expect(dto.pagination).toBeInstanceOf(PaginationDto);
    expect(dto.pagination).toMatchObject({ page: 2, pageSize: 10, offset: 10 });
  });

  it.each([
    [{ filters: [{ field: 'a', operation: 'nope' }] }],
    [{ filters: 'a' }],
    [{ sort: [{ column: 'a', order: 'up' }] }],
    [{ sort: {} }],
    [{ pagination: { page: 0 } }],
    [{ pagination: { pageSize: 500 } }],
    [{ extra: 1 }],
  ])('rejects %j through nested validation', (plain) => {
    expect(() => SearchInputDto.validate(plain)).toThrow(InvalidArgumentError);
    expect(() => SearchInputDto.validate(plain)).not.toThrow(OutOfRangeError);
  });

  it('reports the nested violations', () => {
    try {
      SearchInputDto.validate({ pagination: { page: 0 } });
      expect.unreachable();
    } catch (error) {
      expect((error as InvalidArgumentError).details?.['violations']).toEqual(['page must not be less than 1']);
    }
  });

  it('throws OutOfRangeError when the nested pagination passes the limit', () => {
    expect(() => SearchInputDto.validate({ pagination: { page: 101, pageSize: 100 } })).toThrow(OutOfRangeError);
  });
});
