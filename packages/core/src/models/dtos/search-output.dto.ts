import 'reflect-metadata';
import { Expose, Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';
import { BaseDto } from './base.dto.js';

export class SearchOutputDto extends BaseDto {
  static countThreshold: number | undefined;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  totalCount!: number;

  @Expose({ toPlainOnly: true })
  get totalCountEstimated(): boolean {
    const threshold = (this.constructor as typeof SearchOutputDto).countThreshold;
    return threshold !== undefined && this.totalCount > threshold;
  }
}

export class ExactSearchOutputDto extends SearchOutputDto {
  @Expose({ toPlainOnly: true })
  override get totalCountEstimated(): boolean {
    return false;
  }
}
