import 'reflect-metadata';
import { IsInt, IsOptional, IsPositive, IsString, IsUrl } from 'class-validator';
import { BaseDto } from './base.dto.js';

export class ParsianPaymentRequestDto extends BaseDto {
  @IsInt()
  @IsPositive()
  amount!: number;

  @IsInt()
  @IsPositive()
  orderId!: number;

  @IsUrl({ protocols: ['http', 'https'], require_protocol: true, require_tld: false })
  callbackUrl!: string;

  @IsOptional()
  @IsString()
  additionalData?: string;

  @IsOptional()
  @IsString()
  originator?: string;
}

export class ParsianPaymentResponseDto extends BaseDto {
  token?: number;
  status?: number;
  message?: string;
}

export class ParsianConfirmRequestDto extends BaseDto {
  @IsInt()
  @IsPositive()
  token!: number;
}

export class ParsianConfirmResponseDto extends BaseDto {
  status?: number;
  rrn?: number;
  cardNumberMasked?: string;
  token?: number;
}

export class ParsianConfirmWithAmountRequestDto extends BaseDto {
  @IsInt()
  @IsPositive()
  token!: number;

  @IsInt()
  @IsPositive()
  orderId!: number;

  @IsInt()
  @IsPositive()
  amount!: number;
}

export class ParsianConfirmWithAmountResponseDto extends ParsianConfirmResponseDto {}

export class ParsianReverseRequestDto extends BaseDto {
  @IsInt()
  @IsPositive()
  token!: number;
}

export class ParsianReverseResponseDto extends BaseDto {
  status?: number;
  message?: string;
  token?: number;
}
