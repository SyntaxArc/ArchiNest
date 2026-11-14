import { BaseDto } from '@archinest/core';
import type { User } from '../../entities/user/user.entity.js';

export class CreateUserCommandDto extends BaseDto {
  email!: string;
  username!: string;
  passwordHash!: string;
}

export class DeleteUserCommandDto extends BaseDto {
  uuid!: string;
}

export class GetUserByUuidQueryDto extends BaseDto {
  uuid!: string;
}

export class ExistsUserByEmailQueryDto extends BaseDto {
  email!: string;
}

export class ExistsUserByUsernameQueryDto extends BaseDto {
  username!: string;
}

export class UserResponseDto extends BaseDto {
  uuid!: string;
  email!: string;
  username!: string;
  createdAt!: Date;

  static fromEntity(user: User): UserResponseDto {
    return UserResponseDto.from({
      uuid: user.uuid,
      email: user.email,
      username: user.username,
      createdAt: user.createdAt,
    });
  }
}
