import { Injectable } from '@nestjs/common';
import {
  CreateUserCommandDto,
  DeleteUserCommandDto,
  ExistsUserByEmailQueryDto,
  ExistsUserByUsernameQueryDto,
  GetUserByUuidQueryDto,
  UserResponseDto,
} from '@/models/dtos/user/user-repository.dto.js';
import { UserPostgresAdapter } from './adapters/user-postgres.adapter.js';

@Injectable()
export class UserRepository {
  constructor(private readonly postgres: UserPostgresAdapter) {}

  async create(command: CreateUserCommandDto): Promise<UserResponseDto> {
    return UserResponseDto.fromEntity(await this.postgres.insert(command));
  }

  async findByUuid(query: GetUserByUuidQueryDto): Promise<UserResponseDto | null> {
    const user = await this.postgres.findActiveByUuid(query.uuid);
    return user === null ? null : UserResponseDto.fromEntity(user);
  }

  existsByEmail(query: ExistsUserByEmailQueryDto): Promise<boolean> {
    return this.postgres.existsByEmail(query.email);
  }

  existsByUsername(query: ExistsUserByUsernameQueryDto): Promise<boolean> {
    return this.postgres.existsByUsername(query.username);
  }

  async delete(command: DeleteUserCommandDto): Promise<UserResponseDto | null> {
    const user = await this.postgres.markDeleted(command.uuid);
    return user === null ? null : UserResponseDto.fromEntity(user);
  }
}
