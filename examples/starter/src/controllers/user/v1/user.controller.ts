import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { UserQueryLogic } from '../../../logics/user/user-query.logic.js';
import { UserRegistrationLogic } from '../../../logics/user/user-registration.logic.js';
import { UserRegistrationInputDto, UserSearchInputDto } from '../../../models/dtos/user/v1/user-domain.dto.js';
import type { UserOutputDto, UserSearchOutputDto } from '../../../models/dtos/user/v1/user-domain.dto.js';

@Controller('v1/users')
export class UserV1Controller {
  constructor(
    private readonly registration: UserRegistrationLogic,
    private readonly query: UserQueryLogic,
  ) {}

  @Post()
  register(@Body() input: UserRegistrationInputDto): Promise<UserOutputDto> {
    return this.registration.registerUser(input);
  }

  @Get(':uuid')
  get(@Param('uuid', ParseUUIDPipe) uuid: string): Promise<UserOutputDto> {
    return this.query.getUser(uuid);
  }

  @Get()
  search(@Query() input: UserSearchInputDto): Promise<UserSearchOutputDto> {
    return this.query.searchUsers(input);
  }
}
