import { instanceToPlain, plainToInstance } from 'class-transformer';
import type { ClassConstructor } from 'class-transformer';
import { validateSync } from 'class-validator';
import type { ValidationError } from 'class-validator';
import type { ValidationPipeOptions } from '@nestjs/common';
import { InvalidArgumentError } from '../errors/validation.errors.js';

export const DTO_VALIDATION_DEFAULTS = {
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
} as const satisfies ValidationPipeOptions;

function violationsOf(errors: readonly ValidationError[]): string[] {
  return errors.flatMap((error) => [...Object.values(error.constraints ?? {}), ...violationsOf(error.children ?? [])]);
}

export abstract class BaseDto {
  static from<T extends BaseDto>(this: ClassConstructor<T>, plain: object): T {
    return plainToInstance(this, plain, { exposeDefaultValues: true });
  }

  static validate<T extends BaseDto>(this: ClassConstructor<T>, plain: object): T {
    const instance = plainToInstance(this, plain, { exposeDefaultValues: true });
    const errors = validateSync(instance, { whitelist: true, forbidNonWhitelisted: true });
    if (errors.length > 0) {
      const violations = violationsOf(errors);
      throw new InvalidArgumentError({ violations });
    }
    return instance;
  }

  toPlain(): Record<string, unknown> {
    return instanceToPlain(this);
  }

  toJSON(): Record<string, unknown> {
    return this.toPlain();
  }
}
