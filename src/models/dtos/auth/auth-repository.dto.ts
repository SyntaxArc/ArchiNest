import { BaseDto } from '@archinest/core';

export class PasswordGrantCommandDto extends BaseDto {
  username!: string;
  password!: string;
}

export class RefreshGrantCommandDto extends BaseDto {
  refreshToken!: string;
}

export class EndSessionCommandDto extends BaseDto {
  refreshToken!: string;
}

export class TokensResponseDto extends BaseDto {
  accessToken!: string;
  refreshToken?: string;
  tokenType!: string;
  expiresIn!: number;
}
