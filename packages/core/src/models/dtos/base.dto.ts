import 'reflect-metadata';
import { instanceToPlain, plainToInstance } from 'class-transformer';
import type { ClassConstructor, ClassTransformOptions } from 'class-transformer';
import { validateSync } from 'class-validator';
import type { ValidationError } from 'class-validator';
import type { ValidationPipeOptions } from '@nestjs/common';
import { InvalidArgumentError } from '../errors/validation.errors.js';

function violationsOf(errors: readonly ValidationError[]): string[] {
  return errors.flatMap((error) => [...Object.values(error.constraints ?? {}), ...violationsOf(error.children ?? [])]);
}

function isTextProperty(dto: BaseDto, name: string): boolean {
  const type = Reflect.getMetadata('design:type', dto, name) as unknown;
  return type === undefined || type === String;
}

function strippedItems(items: readonly unknown[]): unknown[] {
  return items.map((item) => (typeof item === 'string' ? item.trim() : strip(item)));
}

function strip<T>(value: T): T {
  if (Array.isArray(value)) return strippedItems(value) as T;
  if (!(value instanceof BaseDto) || !(value.constructor as typeof BaseDto).stripWhitespace) return value;
  const properties = value as unknown as Record<string, unknown>;
  for (const [name, property] of Object.entries(properties)) {
    if (typeof property === 'string') {
      if (isTextProperty(value, name)) properties[name] = property.trim();
    } else {
      properties[name] = strip(property);
    }
  }
  return value;
}

export abstract class BaseDto {
  static readonly stripWhitespace: boolean = true;

  static from<T extends BaseDto>(this: ClassConstructor<T>, plain: object): T {
    return strip(plainToInstance(this, plain, { exposeDefaultValues: true }));
  }

  static validate<T extends BaseDto>(this: ClassConstructor<T>, plain: object): T {
    const instance = strip(plainToInstance(this, plain, { exposeDefaultValues: true }));
    const errors = validateSync(instance, { whitelist: true });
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

export const DTO_VALIDATION_DEFAULTS = {
  whitelist: true,
  transform: true,
  transformerPackage: {
    plainToInstance: <T>(type: ClassConstructor<T>, plain: unknown, options?: ClassTransformOptions): T | T[] =>
      strip(plainToInstance(type, plain, options)),
    classToPlain: (value: unknown, options?: ClassTransformOptions): Record<string, unknown> => instanceToPlain(value, options),
  },
} as const satisfies ValidationPipeOptions;
