import 'reflect-metadata';
import { IsBoolean, IsInt, IsObject, IsString, Min } from 'class-validator';
import { BaseDto } from './base.dto.js';

export class VaultLeaseDto extends BaseDto {
  @IsString()
  leaseId!: string;

  @IsInt()
  @Min(0)
  leaseDuration!: number;

  @IsBoolean()
  renewable!: boolean;

  @IsObject()
  data: Record<string, unknown> = {};
}
