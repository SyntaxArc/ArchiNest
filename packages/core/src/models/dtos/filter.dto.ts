import { IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import type { Filter } from '../../adapters/base/sql/search.types.js';
import { FilterOperationType } from '../types/filter-operation.type.js';
import { BaseDto } from './base.dto.js';

export class FilterDto extends BaseDto implements Filter {
  @IsString()
  @IsNotEmpty()
  field!: string;

  @IsEnum(FilterOperationType)
  operation!: FilterOperationType;

  @IsOptional()
  value?: unknown;
}
