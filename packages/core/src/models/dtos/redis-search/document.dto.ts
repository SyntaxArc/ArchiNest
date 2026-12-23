import { IsArray, IsNumber, IsObject, IsOptional, IsString } from 'class-validator';
import type { JsonValue } from '../../types/redis-search.types.js';
import { BaseDto } from '../base.dto.js';

export class HashDocumentUpsertDto extends BaseDto {
  @IsString()
  docId!: string;

  @IsObject()
  fields!: Record<string, string | number>;

  @IsOptional()
  @IsString()
  vectorField?: string;

  @IsOptional()
  @IsArray()
  @IsNumber({}, { each: true })
  vector?: number[];
}

export class JsonDocumentUpsertDto extends BaseDto {
  @IsString()
  docId!: string;

  @IsObject()
  payload!: Record<string, JsonValue>;

  @IsString()
  jsonPath = '$';
}
