import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ActorId } from '@/helpers/decorators/actor-id.decorator.js';
import {
  CreateUserInputDto,
  DeleteUserInputDto,
  GetUserInputDto,
} from '@/models/dtos/user/v1/user-domain.dto.js';
import type { CreateUserOutputDto, GetUserOutputDto } from '@/models/dtos/user/v1/user-domain.dto.js';
import { CreateUserRestInputDto } from '@/models/dtos/user/v1/user-rest.dto.js';
import { UserLogic } from '@/logics/user/user.logic.js';

@Controller({ path: 'users', version: '1' })
export class UserV1Controller {
  constructor(private readonly users: UserLogic) {}

  @Post()
  create(@Body() body: CreateUserRestInputDto, @ActorId() actorId: string): Promise<CreateUserOutputDto> {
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
  @HttpCode(204)
  async remove(@Param('uuid', ParseUUIDPipe) uuid: string, @ActorId() actorId: string): Promise<void> {
    await this.users.deleteUser(DeleteUserInputDto.from({ actorId, uuid }));
  }
}
