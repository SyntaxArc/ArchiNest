import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { InvalidArgumentError } from '../errors/validation.errors.js';
import { FilterOperationType } from '../types/filter-operation.type.js';
import { FilterDto } from './filter.dto.js';

describe('FilterDto', () => {
  it('accepts a field, an operation and a value', () => {
    const dto = FilterDto.validate({ field: 'rank', operation: 'greater-than', value: 3 });

    expect(dto).toMatchObject({ field: 'rank', operation: FilterOperationType.GreaterThan, value: 3 });
  });

  it('accepts a filter without a value', () => {
    expect(FilterDto.validate({ field: 'deletedAt', operation: FilterOperationType.IsNull }).value).toBeUndefined();
  });

  it.each([
    [{ operation: 'equal', value: 1 }],
    [{ field: '', operation: 'equal' }],
    [{ field: 'a' }],
    [{ field: 'a', operation: 'nope' }],
    [{ field: 'a', operation: 'equal', extra: 1 }],
  ])('rejects %j', (plain) => {
    expect(() => FilterDto.validate(plain)).toThrow(InvalidArgumentError);
  });
});
