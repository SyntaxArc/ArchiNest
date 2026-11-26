import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { InvalidArgumentError } from '../errors/validation.errors.js';
import { SortOrderType } from '../types/sort-order.type.js';
import { SortDto } from './sort.dto.js';

describe('SortDto', () => {
  it('defaults to createdAt descending', () => {
    expect(SortDto.validate({})).toMatchObject({ column: 'createdAt', order: SortOrderType.Descending });
    expect(SortDto.default()).toMatchObject({ column: 'createdAt', order: SortOrderType.Descending });
  });

  it('returns a new instance from default()', () => {
    expect(SortDto.default()).not.toBe(SortDto.default());
    expect(SortDto.default()).toBeInstanceOf(SortDto);
  });

  it('accepts a column and an order', () => {
    const dto = SortDto.validate({ column: 'name', order: 'ASCENDING' });

    expect(dto).toMatchObject({ column: 'name', order: SortOrderType.Ascending });
  });

  it('types the column from a union', () => {
    const dto = SortDto.default<'name' | 'rank'>();
    dto.column = 'rank';

    expect(dto.column).toBe('rank');
  });

  it.each([[{ order: 'asc' }], [{ column: '' }], [{ column: 3 }], [{ extra: true }]])(
    'rejects %j',
    (plain) => {
      expect(() => SortDto.validate(plain)).toThrow(InvalidArgumentError);
    },
  );
});
