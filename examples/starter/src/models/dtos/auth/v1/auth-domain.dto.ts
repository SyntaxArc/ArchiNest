import { IsString, MaxLength, MinLength } from 'class-validator';
import { BaseDto } from '@archinest/core';

export class LoginInputDto extends BaseDto {
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  username!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;
}

export class RefreshInputDto extends BaseDto {
  @IsString()
  @MinLength(1)
  refreshToken!: string;
}

export class LogoutInputDto extends BaseDto {
  @IsString()
  @MinLength(1)
  refreshToken!: string;
}

export class TokenOutputDto extends BaseDto {
  accessToken!: string;
  refreshToken?: string;
  tokenType!: string;
  expiresIn!: number;
}
