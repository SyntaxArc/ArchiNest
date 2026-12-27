import { BaseDto } from '@archinest/core';

export class CreateUserCommandDto extends BaseDto {
  username!: string;
  email!: string;
}

export class SearchUsersQueryDto extends BaseDto {
  username?: string;
  limit = 20;
}

export class UserResponseDto extends BaseDto {
  uuid!: string;
  username!: string;
  email!: string;
}
