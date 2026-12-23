import 'reflect-metadata';
import { describe, expect, it, afterEach } from 'vitest';
import { usePaginationSettings } from '../../adapters/base/sql/pagination.settings.js';
import { validatePagination } from '../../adapters/base/sql/search.validation.js';
import { BaseConfig } from '../../configs/base.config.js';
import { buildConfig } from '../../configs/env-loader.js';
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
    expect(PaginationDto.maxItems()).toBe(10000);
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

describe('PAGINATION settings', () => {
  afterEach(() => usePaginationSettings(undefined));

  it('set the limit of the DTO and of validatePagination', () => {
    usePaginationSettings({ MAX_ITEMS: 50 });

    expect(PaginationDto.validate({ page: 5, pageSize: 10 }).offset).toBe(40);
    expect(() => PaginationDto.validate({ page: 6, pageSize: 10 })).toThrow(OutOfRangeError);
    expect(() => validatePagination({ page: 6, pageSize: 10 })).toThrow(OutOfRangeError);
  });

  it('give way to the MAX_ITEMS of a subclass', () => {
    usePaginationSettings({ MAX_ITEMS: 50 });
    class Deeper extends PaginationDto {
      static override MAX_ITEMS = 100;
    }

    expect(Deeper.validate({ page: 10, pageSize: 10 }).page).toBe(10);
  });

  it('are registered by buildConfig', () => {
    class Config extends BaseConfig {}

    buildConfig(Config, { PAGINATION__MAX_ITEMS: '50' });

    expect(PaginationDto.maxItems()).toBe(50);
    expect(() => buildConfig(Config, { PAGINATION__MAX_ITEMS: '0' })).toThrow('PAGINATION__MAX_ITEMS');
  });
});

