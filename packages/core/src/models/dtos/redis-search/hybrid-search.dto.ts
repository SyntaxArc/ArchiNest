import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, Min, ValidateNested } from 'class-validator';
import { BaseDto } from '../base.dto.js';
import { IsSearchIdentifier } from './identifier.decorator.js';

export class HybridSearchClauseDto extends BaseDto {
  @IsString()
  query!: string;

  @IsOptional()
  @IsSearchIdentifier()
  scorer?: string;

  @IsOptional()
  @IsSearchIdentifier()
  yieldScoreAs?: string;
}

export class HybridVsimClauseDto extends BaseDto {
  @IsSearchIdentifier()
  field!: string;

  @IsSearchIdentifier()
  vectorParam = 'vector';

  @IsIn(['KNN', 'RANGE'])
  method: 'KNN' | 'RANGE' = 'KNN';

  @IsOptional()
  @IsInt()
  @IsPositive()
  k?: number;

  @IsOptional()
  @IsInt()
  @IsPositive()
  efRuntime?: number;

  @IsOptional()
  @IsNumber()
  radius?: number;

  @IsOptional()
  @IsNumber()
  epsilon?: number;

  @IsOptional()
  @IsString()
  filter?: string;

  @IsOptional()
  @IsSearchIdentifier()
  yieldScoreAs?: string;
}

export class HybridCombineDto extends BaseDto {
  @IsIn(['RRF', 'LINEAR'])
  method!: 'RRF' | 'LINEAR';

  @IsOptional()
  @IsNumber()
  constant?: number;

  @IsOptional()
  @IsInt()
  @IsPositive()
  window?: number;

  @IsOptional()
  @IsNumber()
  alpha?: number;

  @IsOptional()
  @IsNumber()
  beta?: number;

  @IsOptional()
  @IsSearchIdentifier()
  yieldScoreAs?: string;
}

export class HybridQueryDto extends BaseDto {
  @ValidateNested()
  @Type(() => HybridSearchClauseDto)
  search!: HybridSearchClauseDto;

  @ValidateNested()
  @Type(() => HybridVsimClauseDto)
  vsim!: HybridVsimClauseDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => HybridCombineDto)
  combine?: HybridCombineDto;

  @IsOptional()
  @IsArray()
  @IsSearchIdentifier({ each: true })
  load?: string[];

  @IsOptional()
  @IsInt()
  @Min(0)
  offset?: number;

  @IsOptional()
  @IsInt()
  @IsPositive()
  limit?: number;

  @IsOptional()
  @IsSearchIdentifier()
  sortBy?: string;

  @IsIn(['ASC', 'DESC'])
  sortDirection: 'ASC' | 'DESC' = 'ASC';

  @IsOptional()
  @IsInt()
  @IsPositive()
  timeoutMs?: number;

  @IsBoolean()
  explainScore = false;
}

export interface HybridResult {
  totalResults: number;
  results: Record<string, unknown>[];
  warnings: string[];
  executionTime: number;
}
