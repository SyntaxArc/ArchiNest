import 'reflect-metadata';
import { Expose, Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';
import { runtimeSettings } from '../runtime-settings.js';
import { BaseDto } from './base.dto.js';

export class SearchOutputDto extends BaseDto {
  static readonly countThresholdConfig: string = 'POSTGRES';

  @Type(() => Number)
  @IsInt()
  @Min(0)
  totalCount!: number;

  @Expose({ toPlainOnly: true })
  get totalCountEstimated(): boolean {
    const { countThresholdConfig } = this.constructor as typeof SearchOutputDto;
    const settings = runtimeSettings() as Record<string, { COUNT_THRESHOLD?: number } | undefined> | undefined;
    const threshold = settings?.[countThresholdConfig]?.COUNT_THRESHOLD;
    return threshold !== undefined && this.totalCount > threshold;
  }
}

export class ExactSearchOutputDto extends SearchOutputDto {
  @Expose({ toPlainOnly: true })
  override get totalCountEstimated(): boolean {
    return false;
  }
}
