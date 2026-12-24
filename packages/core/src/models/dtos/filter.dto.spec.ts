import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { InvalidArgumentError } from '../errors/validation.errors.js';
import { FilterOperationType } from '../types/filter-operation.type.js';
import { FilterDto } from './filter.dto.js';

describe('FilterDto', () => {
  it('accepts a field, an operation and a value', () => {
    const dto = FilterDto.validate({ field: 'rank', operation: 'GREATER_THAN', value: 3 });

    expect(dto).toMatchObject({ field: 'rank', operation: FilterOperationType.GreaterThan, value: 3 });
  });

  it.each(['IN_LIST', 'in_list', 'in-list', ' In-List '])('reads the operation %j', (operation) => {
    expect(FilterDto.validate({ field: 'rank', operation, value: [1] }).operation).toBe(FilterOperationType.InList);
  });

  it('accepts a filter without a value', () => {
    expect(FilterDto.validate({ field: 'deletedAt', operation: FilterOperationType.IsNull }).value).toBeUndefined();
  });

  it.each([
    [{ operation: 'EQUAL', value: 1 }],
    [{ field: '', operation: 'EQUAL' }],
    [{ field: 'a' }],
    [{ field: 'a', operation: 'nope' }],
    [{ field: 'a', operation: 3 }],
  ])('rejects %j', (plain) => {
    expect(() => FilterDto.validate(plain)).toThrow(InvalidArgumentError);
  });
});
