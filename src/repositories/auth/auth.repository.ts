import { Injectable } from '@nestjs/common';
import {
  EndSessionCommandDto,
  PasswordGrantCommandDto,
  RefreshGrantCommandDto,
  TokensResponseDto,
} from '@/models/dtos/auth/auth-repository.dto.js';
import { AuthKeycloakAdapter } from './adapters/auth-keycloak.adapter.js';

@Injectable()
export class AuthRepository {
  constructor(private readonly keycloak: AuthKeycloakAdapter) {}

  async passwordGrant(command: PasswordGrantCommandDto): Promise<TokensResponseDto> {
    return TokensResponseDto.from(await this.keycloak.passwordGrant(command.username, command.password));
  }

  async refreshGrant(command: RefreshGrantCommandDto): Promise<TokensResponseDto> {
    return TokensResponseDto.from(await this.keycloak.refreshGrant(command.refreshToken));
  }

  endSession(command: EndSessionCommandDto): Promise<void> {
    return this.keycloak.endSession(command.refreshToken);
  }
}
