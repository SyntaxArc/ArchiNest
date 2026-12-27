import { Injectable } from '@nestjs/common';
import { SearchUsersQueryDto } from '../../models/dtos/user/user-repository.dto.js';
import type { UserResponseDto } from '../../models/dtos/user/user-repository.dto.js';
import { UserOutputDto, UserSearchOutputDto } from '../../models/dtos/user/v1/user-domain.dto.js';
import type { UserSearchInputDto } from '../../models/dtos/user/v1/user-domain.dto.js';
import { UserNotFoundError } from '../../models/errors/user.errors.js';
import { UserRepository } from '../../repositories/user/user.repository.js';

function toOutput(user: UserResponseDto): UserOutputDto {
  return UserOutputDto.from({ uuid: user.uuid, username: user.username, email: user.email });
}

@Injectable()
export class UserQueryLogic {
  constructor(private readonly users: UserRepository) {}

  async getUser(uuid: string): Promise<UserOutputDto> {
    const user = await this.users.getUserByUuid(uuid);
    if (user === null) throw new UserNotFoundError({ uuid });
    return toOutput(user);
  }

  async searchUsers(input: UserSearchInputDto): Promise<UserSearchOutputDto> {
    const found = await this.users.searchUsers(SearchUsersQueryDto.from({ username: input.username, limit: input.limit }));
    return UserSearchOutputDto.from({ users: found.map(toOutput) });
  }
}
