import { Type } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { UseSearchHistory, VectorHybridPolicy } from '../../types/redis-search.types.js';
import { BaseDto } from '../base.dto.js';
import { escapeText } from './escaping.js';
import { IsSearchIdentifier } from './identifier.decorator.js';

export class VectorQueryRuntimeDto extends BaseDto {
  @IsOptional()
  @IsInt()
  efRuntime?: number;

  @IsOptional()
  @IsNumber()
  epsilon?: number;

  @IsOptional()
  @IsEnum(VectorHybridPolicy)
  hybridPolicy?: VectorHybridPolicy;

  @IsOptional()
  @IsInt()
  batchSize?: number;

  @IsOptional()
  @IsNumber()
  shardKRatio?: number;

  @IsOptional()
  @IsInt()
  searchWindowSize?: number;

  @IsOptional()
  @IsEnum(UseSearchHistory)
  useSearchHistory?: UseSearchHistory;

  @IsOptional()
  @IsInt()
  searchBufferCapacity?: number;
}

export class KnnQueryDto extends BaseDto {
  @IsArray()
  @IsNumber({}, { each: true })
  vector!: number[];

  @IsSearchIdentifier()
  vectorField = 'embedding';

  @IsInt()
  @IsPositive()
  k = 10;

  @IsOptional()
  @IsString()
  filterExpr?: string;

  @IsOptional()
  @IsSearchIdentifier({ each: true })
  returnFields?: string[];

  @IsSearchIdentifier()
  scoreField = 'score';

  @IsOptional()
  @ValidateNested()
  @Type(() => VectorQueryRuntimeDto)
  runtime?: VectorQueryRuntimeDto;
}

export class RangeQueryDto extends BaseDto {
  @IsArray()
  @IsNumber({}, { each: true })
  vector!: number[];

  @IsSearchIdentifier()
  vectorField = 'embedding';

  @IsNumber()
  radius!: number;

  @IsOptional()
  @IsString()
  filterExpr?: string;

  @IsIn(['and', 'or'])
  filterMode: 'and' | 'or' = 'and';

  @IsOptional()
  @IsSearchIdentifier({ each: true })
  returnFields?: string[];

  @IsOptional()
  @IsSearchIdentifier()
  scoreField?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => VectorQueryRuntimeDto)
  runtime?: VectorQueryRuntimeDto;
}

export interface TextQueryOptions {
  returnFields?: string[];
  offset?: number;
  limit?: number;
  textScorer?: string;
}

export type KnnOptions = Partial<Omit<KnnQueryDto, 'vector' | keyof BaseDto>>;

export type RangeOptions = Partial<Omit<RangeQueryDto, 'vector' | 'radius' | keyof BaseDto>> & {
  radius: number;
  limit?: number;
};

export class SearchQueryDto extends BaseDto {
  @IsString()
  query = '*';

  @IsOptional()
  @IsSearchIdentifier({ each: true })
  returnFields?: string[];

  @IsInt()
  @Min(0)
  offset = 0;

  @IsInt()
  @Min(0)
  limit = 10;

  @IsOptional()
  @IsString()
  textScorer?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => KnnQueryDto)
  knn?: KnnQueryDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => RangeQueryDto)
  range?: RangeQueryDto;

  get isHybrid(): boolean {
    return this.knn !== undefined && this.query !== '*';
  }

  get isRange(): boolean {
    return this.range !== undefined;
  }

  static fromText(text: string, options: TextQueryOptions = {}): SearchQueryDto {
    const terms = text.split(/\s+/).filter((term) => term !== '').map(escapeText);
    return SearchQueryDto.validate({ ...options, query: terms.length > 0 ? terms.join(' ') : '*' });
  }

  static fromKnn(vector: number[], options: KnnOptions = {}): SearchQueryDto {
    return SearchQueryDto.validate({ knn: { ...options, vector } });
  }

  static fromRange(vector: number[], options: RangeOptions): SearchQueryDto {
    const { limit = 10, ...range } = options;
    return SearchQueryDto.validate({ limit, range: { ...range, vector } });
  }

  static fromHybrid(
    textQuery: string,
    vector: number[],
    options: KnnOptions & { textScorer?: string } = {},
  ): SearchQueryDto {
    const { textScorer, ...knn } = options;
    return SearchQueryDto.validate({
      query: textQuery,
      ...(textScorer === undefined ? {} : { textScorer }),
      knn: { ...knn, vector },
    });
  }
}
