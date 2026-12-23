import 'reflect-metadata';
import { Type } from 'class-transformer';
import type { ClassConstructor } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';
import { maxPaginationItems } from '../../adapters/base/sql/pagination.settings.js';
import type { Pagination } from '../../adapters/base/sql/search.types.js';
import { paginationOffset, validatePagination } from '../../adapters/base/sql/search.validation.js';
import { BaseDto } from './base.dto.js';

export class PaginationDto extends BaseDto implements Pagination {
  static MAX_ITEMS: number | undefined;

  static maxItems(): number {
    return this.MAX_ITEMS ?? maxPaginationItems();
  }

  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 10;

  static override validate<T extends BaseDto>(this: ClassConstructor<T>, plain: object): T {
    const instance = BaseDto.validate.call(this, plain) as T;
    validatePagination(instance as unknown as Pagination, (this as unknown as typeof PaginationDto).maxItems());
    return instance;
  }

  get offset(): number {
    return paginationOffset(this);
  }
}
