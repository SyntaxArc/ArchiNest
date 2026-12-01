import { BaseDto } from '@archinest/core';

export class CreateUserInputDto extends BaseDto {
  actorId!: string;
  email!: string;
  username!: string;
  password!: string;
}

export class CreateUserOutputDto extends BaseDto {
  uuid!: string;
  email!: string;
  username!: string;
  createdAt!: Date;
}

export class GetUserInputDto extends BaseDto {
  uuid!: string;
}

export class GetUserOutputDto extends BaseDto {
  uuid!: string;
  email!: string;
  username!: string;
  createdAt!: Date;
}

export class DeleteUserInputDto extends BaseDto {
  actorId!: string;
  uuid!: string;
}
