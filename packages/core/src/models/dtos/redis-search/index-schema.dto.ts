import { Transform, plainToInstance } from 'class-transformer';
import {
  Equals,
  IsArray,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  ValidateBy,
  ValidateNested,
} from 'class-validator';
import type { ValidationArguments } from 'class-validator';
import {
  RedisIndexType,
  VectorAlgorithm,
  VectorCompression,
  VectorDistanceMetric,
  VectorType,
} from '../../types/redis-search.types.js';
import { BaseDto } from '../base.dto.js';

const HNSW_ONLY = ['m', 'efConstruction', 'efRuntime'] as const;
const SVS_ONLY = [
  'compression',
  'constructionWindowSize',
  'graphMaxDegree',
  'searchWindowSize',
  'trainingThreshold',
  'reduce',
] as const;

export class TextFieldConfig extends BaseDto {
  @Equals('text')
  fieldType = 'text' as const;

  @IsString()
  name!: string;
}

export class TagFieldConfig extends BaseDto {
  @Equals('tag')
  fieldType = 'tag' as const;

  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  separator?: string;
}

export class NumericFieldConfig extends BaseDto {
  @Equals('numeric')
  fieldType = 'numeric' as const;

  @IsString()
  name!: string;
}

function algorithmProblem(field: VectorFieldConfig): string | undefined {
  const set = (names: readonly (keyof VectorFieldConfig)[]): string[] => names.filter((name) => field[name] !== undefined);
  if (field.algorithm === VectorAlgorithm.Flat) {
    const invalid = set([...HNSW_ONLY, ...SVS_ONLY]);
    return invalid.length > 0 ? `FLAT indexes do not support tuning attributes: ${invalid.join(', ')}` : undefined;
  }
  if (field.algorithm === VectorAlgorithm.Hnsw) {
    const invalid = set(SVS_ONLY);
    return invalid.length > 0 ? `HNSW indexes do not support SVS-VAMANA attributes: ${invalid.join(', ')}` : undefined;
  }
  const invalid = set(HNSW_ONLY);
  if (invalid.length > 0) return `SVS-VAMANA indexes do not support HNSW attributes: ${invalid.join(', ')}`;
  return field.vectorType === VectorType.Float16 || field.vectorType === VectorType.Float32
    ? undefined
    : 'SVS-VAMANA indexes support FLOAT16 and FLOAT32 vector types only';
}

function SupportsItsAttributes(): PropertyDecorator {
  return ValidateBy({
    name: 'supportsItsAttributes',
    validator: {
      validate: (_value: unknown, args?: ValidationArguments) =>
        algorithmProblem(args?.object as VectorFieldConfig) === undefined,
      defaultMessage: (args?: ValidationArguments) => algorithmProblem(args?.object as VectorFieldConfig) ?? '',
    },
  });
}

export class VectorFieldConfig extends BaseDto {
  @Equals('vector')
  fieldType = 'vector' as const;

  @IsString()
  name!: string;

  @IsInt()
  @IsPositive()
  dim!: number;

  @IsEnum(VectorDistanceMetric)
  distanceMetric: VectorDistanceMetric = VectorDistanceMetric.Cosine;

  @IsEnum(VectorAlgorithm)
  @SupportsItsAttributes()
  algorithm: VectorAlgorithm = VectorAlgorithm.Hnsw;

  @IsEnum(VectorType)
  vectorType: VectorType = VectorType.Float32;

  @IsOptional()
  @IsInt()
  m?: number;

  @IsOptional()
  @IsInt()
  efConstruction?: number;

  @IsOptional()
  @IsInt()
  efRuntime?: number;

  @IsOptional()
  @IsNumber()
  epsilon?: number;

  @IsOptional()
  @IsEnum(VectorCompression)
  compression?: VectorCompression;

  @IsOptional()
  @IsInt()
  constructionWindowSize?: number;

  @IsOptional()
  @IsInt()
  graphMaxDegree?: number;

  @IsOptional()
  @IsInt()
  searchWindowSize?: number;

  @IsOptional()
  @IsInt()
  trainingThreshold?: number;

  @IsOptional()
  @IsInt()
  reduce?: number;
}

export type IndexFieldConfig = TextFieldConfig | TagFieldConfig | NumericFieldConfig | VectorFieldConfig;

const FIELD_CLASSES = {
  text: TextFieldConfig,
  tag: TagFieldConfig,
  numeric: NumericFieldConfig,
  vector: VectorFieldConfig,
};

function toFieldConfig(field: unknown): unknown {
  const type = (field as { fieldType?: string } | null)?.fieldType ?? '';
  if (!Object.hasOwn(FIELD_CLASSES, type)) return field;
  const target = FIELD_CLASSES[type as keyof typeof FIELD_CLASSES];
  return plainToInstance<IndexFieldConfig, object>(target, field as object, { exposeDefaultValues: true });
}

export class IndexSchemaDto extends BaseDto {
  @Transform(({ value }: { value: unknown }) => (Array.isArray(value) ? value.map(toFieldConfig) : value))
  @IsArray()
  @ValidateNested({ each: true })
  fields!: IndexFieldConfig[];

  @IsEnum(RedisIndexType)
  indexType: RedisIndexType = RedisIndexType.Hash;
}
