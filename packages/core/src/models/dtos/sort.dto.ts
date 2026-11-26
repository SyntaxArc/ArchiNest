import { IsEnum, IsNotEmpty, IsString } from 'class-validator';
import type { Sort } from '../../adapters/base/sql/search.types.js';
import { SortOrderType } from '../types/sort-order.type.js';
import { BaseDto } from './base.dto.js';

export class SortDto<TColumn extends string = string> extends BaseDto implements Sort {
  @IsString()
  @IsNotEmpty()
  column: TColumn = 'createdAt' as TColumn;

  @IsEnum(SortOrderType)
  order: SortOrderType = SortOrderType.Descending;

  static default<TColumn extends string = string>(): SortDto<TColumn> {
    return new SortDto<TColumn>();
  }
}
