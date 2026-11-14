import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { Public } from '@archinest/keycloak';
import { AuthLogic } from '@/logics/auth/auth.logic.js';
import { LoginInputDto, LogoutInputDto, RefreshInputDto } from '@/models/dtos/auth/v1/auth-domain.dto.js';
import type { TokenOutputDto } from '@/models/dtos/auth/v1/auth-domain.dto.js';

@Public()
@Controller({ path: 'auth', version: '1' })
export class AuthV1Controller {
  constructor(private readonly auth: AuthLogic) {}

  @Post('token')
  @HttpCode(200)
  login(@Body() body: LoginInputDto): Promise<TokenOutputDto> {
    return this.auth.login(body);
  }

  @Post('refresh')
  @HttpCode(200)
  refresh(@Body() body: RefreshInputDto): Promise<TokenOutputDto> {
    return this.auth.refresh(body);
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Body() body: LogoutInputDto): Promise<void> {
    await this.auth.logout(body);
  }
}
