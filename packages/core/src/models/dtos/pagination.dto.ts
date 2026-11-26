import 'reflect-metadata';
import { Type } from 'class-transformer';
import type { ClassConstructor } from 'class-transformer';
import { IsInt, Max, Min, Validate, ValidatorConstraint } from 'class-validator';
import type { ValidationArguments, ValidatorConstraintInterface } from 'class-validator';
import { DEFAULT_MAX_ITEMS } from '../../adapters/base/sql/search.types.js';
import type { Pagination } from '../../adapters/base/sql/search.types.js';
import { paginationOffset } from '../../adapters/base/sql/search.validation.js';
import { InvalidArgumentError, OutOfRangeError } from '../errors/validation.errors.js';
import { BaseDto } from './base.dto.js';

const MAX_ITEMS_MESSAGE = 'page * pageSize must not exceed';

function maxItemsOf(target: unknown): number {
  return (target as { MAX_ITEMS?: number }).MAX_ITEMS ?? DEFAULT_MAX_ITEMS;
}

@ValidatorConstraint({ name: 'withinMaxItems', async: false })
class WithinMaxItems implements ValidatorConstraintInterface {
  validate(_value: unknown, args: ValidationArguments): boolean {
    const { page, pageSize } = args.object as Pagination;
    return page * pageSize <= maxItemsOf(args.object.constructor);
  }

  defaultMessage(args: ValidationArguments): string {
    return `${MAX_ITEMS_MESSAGE} ${maxItemsOf(args.object.constructor)}`;
  }
}

export function toOutOfRange(error: unknown, maxItems: number): unknown {
  if (!(error instanceof InvalidArgumentError)) return error;
  const violations = (error.details?.['violations'] ?? []) as string[];
  const onlyOverflow = violations.length > 0 && violations.every((violation) => violation.startsWith(MAX_ITEMS_MESSAGE));
  return onlyOverflow ? new OutOfRangeError({ maxItems }, { cause: error }) : error;
}

export class PaginationDto extends BaseDto implements Pagination {
  static MAX_ITEMS = DEFAULT_MAX_ITEMS;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  @Validate(WithinMaxItems)
  pageSize = 10;

  static override validate<T extends BaseDto>(this: ClassConstructor<T>, plain: object): T {
    try {
      return BaseDto.validate.call(this, plain) as T;
    } catch (error) {
      throw toOutOfRange(error, maxItemsOf(this));
    }
  }

  get offset(): number {
    return paginationOffset(this);
  }
}
