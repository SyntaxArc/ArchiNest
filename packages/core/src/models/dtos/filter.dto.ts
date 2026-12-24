import { Transform } from 'class-transformer';
import { IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import type { Filter } from '../../adapters/base/sql/search.types.js';
import { FilterOperationType } from '../types/filter-operation.type.js';
import { BaseDto } from './base.dto.js';

function operationName(value: unknown): unknown {
  return typeof value === 'string' ? value.trim().toUpperCase().replaceAll('-', '_') : value;
}

export class FilterDto extends BaseDto implements Filter {
  @IsString()
  @IsNotEmpty()
  field!: string;

  @Transform(({ value }) => operationName(value), { toClassOnly: true })
  @IsEnum(FilterOperationType)
  operation!: FilterOperationType;

  @IsOptional()
  value?: unknown;
}
