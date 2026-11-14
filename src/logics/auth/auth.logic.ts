import { Injectable } from '@nestjs/common';
import {
  EndSessionCommandDto,
  PasswordGrantCommandDto,
  RefreshGrantCommandDto,
} from '@/models/dtos/auth/auth-repository.dto.js';
import { TokenOutputDto } from '@/models/dtos/auth/v1/auth-domain.dto.js';
import type { LoginInputDto, LogoutInputDto, RefreshInputDto } from '@/models/dtos/auth/v1/auth-domain.dto.js';
import { AuthRepository } from '@/repositories/auth/auth.repository.js';

@Injectable()
export class AuthLogic {
  constructor(private readonly auth: AuthRepository) {}

  async login(input: LoginInputDto): Promise<TokenOutputDto> {
    const tokens = await this.auth.passwordGrant(
      PasswordGrantCommandDto.from({ username: input.username, password: input.password }),
    );
    return TokenOutputDto.from(tokens);
  }

  async refresh(input: RefreshInputDto): Promise<TokenOutputDto> {
    const tokens = await this.auth.refreshGrant(RefreshGrantCommandDto.from({ refreshToken: input.refreshToken }));
    return TokenOutputDto.from(tokens);
  }

  async logout(input: LogoutInputDto): Promise<void> {
    await this.auth.endSession(EndSessionCommandDto.from({ refreshToken: input.refreshToken }));
  }
}
