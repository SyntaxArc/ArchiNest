import { IsEmail, IsString, Length, Matches, MaxLength, MinLength } from 'class-validator';
import { BaseDto } from '@archinest/core';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, USERNAME_PATTERN } from '../../../types/user.types.js';

export class CreateUserRestInputDto extends BaseDto {
  @IsEmail()
  email!: string;

  @IsString()
  @Length(3, 32)
  @Matches(USERNAME_PATTERN)
  username!: string;

  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH)
  @MaxLength(PASSWORD_MAX_LENGTH)
  password!: string;
}
