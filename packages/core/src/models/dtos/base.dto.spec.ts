import 'reflect-metadata';
import { Type } from 'class-transformer';
import { IsEmail, IsInt, IsOptional, IsString, ValidateNested } from 'class-validator';
import { ValidationPipe } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { InvalidArgumentError } from '../errors/validation.errors.js';
import { BaseDto, DTO_VALIDATION_DEFAULTS } from './base.dto.js';

class CreateThingDto extends BaseDto {
  @IsEmail()
  email!: string;

  @IsString()
  name = 'anonymous';
}

class AddressDto extends BaseDto {
  @IsInt()
  zip!: number;
}

class NestedDto extends BaseDto {
  @ValidateNested()
  @Type(() => AddressDto)
  address!: AddressDto;
}

class TagsDto extends BaseDto {
  @IsString({ each: true })
  tags!: string[];

  @IsOptional()
  anything?: unknown;

  @ValidateNested()
  @Type(() => CreateThingDto)
  thing!: CreateThingDto;
}

class SecretDto extends BaseDto {
  static override readonly stripWhitespace = false;

  @IsString()
  password!: string;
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

  it('reports violations of nested objects', () => {
    try {
      NestedDto.validate({ address: { zip: 'x' } });
      expect.unreachable();
    } catch (error) {
      expect((error as InvalidArgumentError).details?.['violations']).toEqual(['zip must be an integer number']);
    }
  });

  it('strips the whitespace around strings, also in lists and nested DTOs', () => {
    const plain = { tags: [' a ', 'b'], anything: ' kept ', thing: { email: ' a@b.co ', name: ' n ' } };

    expect(TagsDto.validate(plain).toPlain()).toEqual({
      tags: ['a', 'b'],
      anything: ' kept ',
      thing: { email: 'a@b.co', name: 'n' },
    });
    expect(SecretDto.from({ password: ' p ' }).password).toBe(' p ');
  });

  it('ignores unknown keys', () => {
    expect(CreateThingDto.validate({ email: 'a@b.co', extra: 1 }).toPlain()).toEqual({ email: 'a@b.co', name: 'anonymous' });
  });

  it('gives a ValidationPipe the same behaviour', async () => {
    const pipe = new ValidationPipe(DTO_VALIDATION_DEFAULTS);

    const dto = (await pipe.transform(
      { email: ' a@b.co ', extra: 1 },
      { type: 'body', metatype: CreateThingDto },
    )) as CreateThingDto;

    expect(dto).toBeInstanceOf(CreateThingDto);
    expect(dto.toPlain()).toEqual({ email: 'a@b.co', name: 'anonymous' });
  });
});
