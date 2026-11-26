import 'reflect-metadata';
import { IsEmail, IsString } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { InvalidArgumentError } from '../errors/validation.errors.js';
import { BaseDto } from './base.dto.js';

class CreateThingDto extends BaseDto {
  @IsEmail()
  email!: string;

  @IsString()
  name = 'anonymous';
}

describe('BaseDto', () => {
  it('builds a typed instance from a plain object and applies defaults', () => {
    const dto = CreateThingDto.from({ email: 'a@b.co' });

    expect(dto).toBeInstanceOf(CreateThingDto);
    expect(dto.name).toBe('anonymous');
  });

  it('serializes to a plain object', () => {
    const dto = CreateThingDto.from({ email: 'a@b.co', name: 'n' });

    expect(dto.toPlain()).toEqual({ email: 'a@b.co', name: 'n' });
    expect(JSON.parse(JSON.stringify(dto))).toEqual({ email: 'a@b.co', name: 'n' });
  });

  it('validates and reports violations as an InvalidArgumentError', () => {
    expect(() => CreateThingDto.validate({ email: 'nope' })).toThrow(InvalidArgumentError);
    expect(CreateThingDto.validate({ email: 'a@b.co' }).email).toBe('a@b.co');
  });
});
