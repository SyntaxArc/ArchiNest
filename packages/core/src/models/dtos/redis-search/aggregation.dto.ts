import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { BaseDto } from '../base.dto.js';
import { IsSearchIdentifier } from './identifier.decorator.js';

const upper = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.toUpperCase() : value);

export class AggregationDto extends BaseDto {
  @IsString()
  query = '*';

  @IsOptional()
  @IsSearchIdentifier({ each: true })
  groupBy?: string[];

  @IsOptional()
  @IsSearchIdentifier()
  reduceField?: string;

  @IsOptional()
  @IsIn(['COUNT', 'COLLECT'])
  reduceFunction?: 'COUNT' | 'COLLECT';

  @IsSearchIdentifier({ each: true })
  collectFields: string[] = [];

  @IsOptional()
  @IsSearchIdentifier()
  collectSortBy?: string;

  @Transform(upper)
  @IsIn(['ASC', 'DESC'])
  collectSortDirection: 'ASC' | 'DESC' = 'ASC';

  @IsOptional()
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(2)
  @IsInt({ each: true })
  @Min(0, { each: true })
  collectLimit?: [number, number];

  @IsOptional()
  @IsSearchIdentifier()
  sortBy?: string;

  @Transform(upper)
  @IsIn(['ASC', 'DESC'])
  sortDirection: 'ASC' | 'DESC' = 'ASC';

  @IsOptional()
  @IsInt()
  limit?: number;
}
