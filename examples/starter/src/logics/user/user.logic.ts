import { Injectable } from '@nestjs/common';
import { Transactional } from '@archinest/core';
import { hashPassword } from '@/helpers/utils/password.js';
import {
  CreateUserCommandDto,
  DeleteUserCommandDto,
  ExistsUserByEmailQueryDto,
  ExistsUserByUsernameQueryDto,
  GetUserByUuidQueryDto,
} from '@/models/dtos/user/user-repository.dto.js';
import {
  CreateUserOutputDto,
  GetUserOutputDto,
} from '@/models/dtos/user/v1/user-domain.dto.js';
import type {
  CreateUserInputDto,
  DeleteUserInputDto,
  GetUserInputDto,
} from '@/models/dtos/user/v1/user-domain.dto.js';
import { UserAlreadyExistsError, UserNotFoundError } from '@/models/errors/user.errors.js';
import { UserRepository } from '@/repositories/user/user.repository.js';

@Injectable()
export class UserLogic {
  constructor(private readonly users: UserRepository) {}

  @Transactional()
  async createUser(input: CreateUserInputDto): Promise<CreateUserOutputDto> {
    if (await this.users.existsByEmail(ExistsUserByEmailQueryDto.from({ email: input.email }))) {
      throw new UserAlreadyExistsError({ email: input.email });
    }
    if (await this.users.existsByUsername(ExistsUserByUsernameQueryDto.from({ username: input.username }))) {
      throw new UserAlreadyExistsError({ username: input.username });
    }
    const passwordHash = await hashPassword(input.password);
    const user = await this.users.create(
      CreateUserCommandDto.from({ email: input.email, username: input.username, passwordHash }),
    );
    return CreateUserOutputDto.from(user);
  }

  async getUser(input: GetUserInputDto): Promise<GetUserOutputDto> {
    const user = await this.users.findByUuid(GetUserByUuidQueryDto.from({ uuid: input.uuid }));
    if (user === null) throw new UserNotFoundError({ uuid: input.uuid });
    return GetUserOutputDto.from(user);
  }

  @Transactional()
  async deleteUser(input: DeleteUserInputDto): Promise<void> {
    const deleted = await this.users.delete(DeleteUserCommandDto.from({ uuid: input.uuid }));
    if (deleted === null) throw new UserNotFoundError({ uuid: input.uuid });
  }
}
