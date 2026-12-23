import 'reflect-metadata';
import { Type } from 'class-transformer';
import type { ClassConstructor } from 'class-transformer';
import { IsArray, IsOptional, ValidateNested } from 'class-validator';
import type { SearchQuery } from '../../adapters/base/sql/search.types.js';
import { validatePagination } from '../../adapters/base/sql/search.validation.js';
import { BaseDto } from './base.dto.js';
import { FilterDto } from './filter.dto.js';
import { PaginationDto } from './pagination.dto.js';
import { SortDto } from './sort.dto.js';

export class SearchInputDto<TColumn extends string = string> extends BaseDto implements SearchQuery {
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => FilterDto)
  filters?: FilterDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SortDto)
  sort?: SortDto<TColumn>[];

  @IsOptional()
  @ValidateNested()
  @Type(() => PaginationDto)
  pagination?: PaginationDto;

  static override validate<T extends BaseDto>(this: ClassConstructor<T>, plain: object): T {
    const instance = BaseDto.validate.call(this, plain) as T;
    const { pagination } = instance as unknown as SearchQuery;
    if (pagination !== undefined) validatePagination(pagination, PaginationDto.maxItems());
    return instance;
  }
}
