import { Injectable } from '@nestjs/common';
import { Transactional } from '@archinest/core';
import { CreateUserCommandDto, SearchUsersQueryDto } from '../../models/dtos/user/user-repository.dto.js';
import { UserOutputDto } from '../../models/dtos/user/v1/user-domain.dto.js';
import type { UserRegistrationInputDto } from '../../models/dtos/user/v1/user-domain.dto.js';
import { UserAlreadyExistsError } from '../../models/errors/user.errors.js';
import { UserRepository } from '../../repositories/user/user.repository.js';

@Injectable()
export class UserRegistrationLogic {
  constructor(private readonly users: UserRepository) {}

  @Transactional()
  async registerUser(input: UserRegistrationInputDto): Promise<UserOutputDto> {
    const existing = await this.users.searchUsers(SearchUsersQueryDto.from({ username: input.username, limit: 1 }));
    if (existing.length > 0) throw new UserAlreadyExistsError({ username: input.username });
    const created = await this.users.createUser(CreateUserCommandDto.from({ username: input.username, email: input.email }));
    return UserOutputDto.from({ uuid: created.uuid, username: created.username, email: created.email });
  }
}
