import 'reflect-metadata';
import { IsInt, IsNotEmpty, IsOptional, IsPositive, IsString, IsUrl, Max, Min } from 'class-validator';
import { BaseDto } from './base.dto.js';

export class SamanPaymentRequestDto extends BaseDto {
  @IsInt()
  @IsPositive()
  amount!: number;

  @IsString()
  @IsNotEmpty()
  resNum!: string;

  @IsUrl({ protocols: ['http', 'https'], require_protocol: true, require_tld: false })
  redirectUrl!: string;

  @IsOptional()
  @IsString()
  cellNumber?: string;

  @IsOptional()
  @IsInt()
  wage?: number;

  @IsInt()
  @Min(20)
  @Max(3600)
  tokenExpiryInMin = 20;

  @IsOptional()
  @IsString()
  hashedCardNumber?: string;
}

export class SamanPaymentResponseDto extends BaseDto {
  status!: number;
  token?: string;
  errorCode?: string;
  errorDesc?: string;
  ipgUrl?: string;
}

export class SamanVerifyRequestDto extends BaseDto {
  @IsString()
  @IsNotEmpty()
  referenceNumber!: string;
}

export class SamanVerifyResponseDto extends BaseDto {
  success!: boolean;
  resultCode!: number;
  resultDescription!: string;
  rrn?: string;
  referenceNumber?: string;
  maskedPan?: string;
  hashedPan?: string;
  originalAmount?: number;
  affectiveAmount?: number;
  traceNo?: string;
}

export class SamanReverseRequestDto extends BaseDto {
  @IsString()
  @IsNotEmpty()
  referenceNumber!: string;
}

export class SamanReverseResponseDto extends BaseDto {
  success!: boolean;
  resultCode!: number;
  resultDescription!: string;
}
