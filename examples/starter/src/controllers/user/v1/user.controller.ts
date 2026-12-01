import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CurrentUser, Roles } from '@archinest/keycloak';
import {
  CreateUserInputDto,
  DeleteUserInputDto,
  GetUserInputDto,
} from '@/models/dtos/user/v1/user-domain.dto.js';
import type { CreateUserOutputDto, GetUserOutputDto } from '@/models/dtos/user/v1/user-domain.dto.js';
import { CreateUserRestInputDto } from '@/models/dtos/user/v1/user-rest.dto.js';
import { Role } from '@/models/types/auth.types.js';
import { UserLogic } from '@/logics/user/user.logic.js';

@Controller({ path: 'users', version: '1' })
export class UserV1Controller {
  constructor(private readonly users: UserLogic) {}

  @Post()
  create(@Body() body: CreateUserRestInputDto, @CurrentUser('actorId') actorId: string): Promise<CreateUserOutputDto> {
    return this.users.createUser(
      CreateUserInputDto.from({
        actorId,
        email: body.email,
        username: body.username,
        password: body.password,
      }),
    );
  }

  @Get(':uuid')
  get(@Param('uuid', ParseUUIDPipe) uuid: string): Promise<GetUserOutputDto> {
    return this.users.getUser(GetUserInputDto.from({ uuid }));
  }

  @Delete(':uuid')
  @Roles(Role.Admin)
  @HttpCode(204)
  async remove(@Param('uuid', ParseUUIDPipe) uuid: string, @CurrentUser('actorId') actorId: string): Promise<void> {
    await this.users.deleteUser(DeleteUserInputDto.from({ actorId, uuid }));
  }
}
