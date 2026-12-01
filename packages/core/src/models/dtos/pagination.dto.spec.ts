import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { InvalidArgumentError, OutOfRangeError } from '../errors/validation.errors.js';
import { PaginationDto } from './pagination.dto.js';

describe('PaginationDto', () => {
  it('defaults to page 1 of 10 items', () => {
    const dto = PaginationDto.validate({});

    expect(dto).toMatchObject({ page: 1, pageSize: 10, offset: 0 });
  });

  it('computes the offset', () => {
    expect(PaginationDto.validate({ page: 3, pageSize: 20 }).offset).toBe(40);
  });

  it('coerces numeric strings from a query string', () => {
    expect(PaginationDto.validate({ page: '2', pageSize: '5' })).toMatchObject({ page: 2, pageSize: 5 });
  });

  it.each([
    [{ page: 0 }],
    [{ page: 1.5 }],
    [{ page: -1 }],
    [{ pageSize: 0 }],
    [{ pageSize: 101 }],
    [{ page: 'abc' }],
    [{ unknown: 1 }],
  ])('rejects %j as an InvalidArgumentError', (plain) => {
    expect(() => PaginationDto.validate(plain)).toThrow(InvalidArgumentError);
    expect(() => PaginationDto.validate(plain)).not.toThrow(OutOfRangeError);
  });

  it('accepts the last page that fits in MAX_ITEMS', () => {
    expect(() => PaginationDto.validate({ page: 100, pageSize: 100 })).not.toThrow();
  });

  it('throws OutOfRangeError when page * pageSize passes MAX_ITEMS', () => {
    expect(PaginationDto.MAX_ITEMS).toBe(10000);
    expect(() => PaginationDto.validate({ page: 101, pageSize: 100 })).toThrow(OutOfRangeError);
  });

  it('honours a subclass limit', () => {
    class SmallPagination extends PaginationDto {
      static override MAX_ITEMS = 50;
    }

    expect(() => SmallPagination.validate({ page: 5, pageSize: 10 })).not.toThrow();
    expect(() => SmallPagination.validate({ page: 6, pageSize: 10 })).toThrow(OutOfRangeError);
  });
});
