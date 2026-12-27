import { Injectable } from '@nestjs/common';
import type { CreateUserCommandDto, SearchUsersQueryDto, UserResponseDto } from '../../models/dtos/user/user-repository.dto.js';
import { UserCacheAdapter } from './adapters/user-cache.adapter.js';
import { UserDbAdapter } from './adapters/user-db.adapter.js';

@Injectable()
export class UserRepository {
  constructor(
    private readonly db: UserDbAdapter,
    private readonly cache: UserCacheAdapter,
  ) {}

  createUser(command: CreateUserCommandDto): Promise<UserResponseDto> {
    return this.db.createUser(command);
  }

  async getUserByUuid(uuid: string): Promise<UserResponseDto | null> {
    const cached = await this.cache.getUser(uuid);
    if (cached !== null) return cached;
    const user = await this.db.getUserByUuid(uuid);
    if (user !== null) await this.cache.setUser(user);
    return user;
  }

  searchUsers(query: SearchUsersQueryDto): Promise<UserResponseDto[]> {
    return this.db.searchUsers(query);
  }
}
