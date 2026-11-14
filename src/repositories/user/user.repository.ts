import { Injectable } from '@nestjs/common';
import {
  CreateUserCommandDto,
  DeleteUserCommandDto,
  ExistsUserByEmailQueryDto,
  ExistsUserByUsernameQueryDto,
  GetUserByUuidQueryDto,
  UserResponseDto,
} from '@/models/dtos/user/user-repository.dto.js';
import { UserPersistencePort } from './adapters/user-persistence.port.js';

@Injectable()
export class UserRepository {
  constructor(private readonly persistence: UserPersistencePort) {}

  async create(command: CreateUserCommandDto): Promise<UserResponseDto> {
    return UserResponseDto.fromEntity(await this.persistence.insert(command));
  }

  async findByUuid(query: GetUserByUuidQueryDto): Promise<UserResponseDto | null> {
    const user = await this.persistence.findActiveByUuid(query.uuid);
    return user === null ? null : UserResponseDto.fromEntity(user);
  }

  existsByEmail(query: ExistsUserByEmailQueryDto): Promise<boolean> {
    return this.persistence.existsByEmail(query.email);
  }

  existsByUsername(query: ExistsUserByUsernameQueryDto): Promise<boolean> {
    return this.persistence.existsByUsername(query.username);
  }

  async delete(command: DeleteUserCommandDto): Promise<UserResponseDto | null> {
    const user = await this.persistence.markDeleted(command.uuid);
    return user === null ? null : UserResponseDto.fromEntity(user);
  }
}
