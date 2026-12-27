import { Type } from 'class-transformer';
import { IsEmail, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { BaseDto } from '@archinest/core';

export class UserRegistrationInputDto extends BaseDto {
  @IsString()
  @Length(3, 32)
  username!: string;

  @IsEmail()
  email!: string;
}

export class UserSearchInputDto extends BaseDto {
  @IsOptional()
  @IsString()
  username?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}

export class UserOutputDto extends BaseDto {
  uuid!: string;
  username!: string;
  email!: string;
}

export class UserSearchOutputDto extends BaseDto {
  users!: UserOutputDto[];
}
