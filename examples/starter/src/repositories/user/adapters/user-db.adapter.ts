import { Injectable } from '@nestjs/common';
import { FilterOperationType } from '@archinest/core';
import { TypeOrmAdapterPort } from '@archinest/postgres-typeorm';
import { UserResponseDto } from '../../../models/dtos/user/user-repository.dto.js';
import type { CreateUserCommandDto, SearchUsersQueryDto } from '../../../models/dtos/user/user-repository.dto.js';
import { User } from '../../../models/entities/user.entity.js';

function toResponse(user: User): UserResponseDto {
  return UserResponseDto.from({ uuid: user.uuid, username: user.username, email: user.email });
}

@Injectable()
export class UserDbAdapter {
  constructor(private readonly db: TypeOrmAdapterPort) {}

  async createUser(command: CreateUserCommandDto): Promise<UserResponseDto> {
    return toResponse(await this.db.create(User, { username: command.username, email: command.email }));
  }

  async getUserByUuid(uuid: string): Promise<UserResponseDto | null> {
    const user = await this.db.getByUuid(User, uuid);
    return user === null ? null : toResponse(user);
  }

  async searchUsers(query: SearchUsersQueryDto): Promise<UserResponseDto[]> {
    const filters =
      query.username === undefined ? [] : [{ field: 'username', operation: FilterOperationType.Equal, value: query.username }];
    const found = await this.db.search(User, { filters, pagination: { page: 1, pageSize: query.limit } });
    return found.items.map(toResponse);
  }
}
