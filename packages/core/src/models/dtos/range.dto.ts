import 'reflect-metadata';
import { Transform, Type } from 'class-transformer';
import type { ClassConstructor } from 'class-transformer';
import { IsDate, IsEnum, IsInt, IsNumberString, IsOptional } from 'class-validator';
import { parseIso } from '../../helpers/utils/datetime/format.js';
import { OutOfRangeError } from '../errors/validation.errors.js';
import { TimeIntervalUnitType } from '../types/time-interval-unit.type.js';
import { BaseDto } from './base.dto.js';

function compareDecimals(first: string, second: string): number {
  const [firstWhole = '0', firstFraction = ''] = first.replace(/^[+-]/, '').split('.');
  const [secondWhole = '0', secondFraction = ''] = second.replace(/^[+-]/, '').split('.');
  const scale = Math.max(firstFraction.length, secondFraction.length);
  const units = (value: string, whole: string, fraction: string): bigint =>
    BigInt(`${whole || '0'}${fraction.padEnd(scale, '0')}`) * (value.startsWith('-') ? -1n : 1n);
  const difference = units(first, firstWhole, firstFraction) - units(second, secondWhole, secondFraction);
  if (difference === 0n) return 0;
  return difference > 0n ? 1 : -1;
}

function toDate({ value }: { value: unknown }): unknown {
  if (typeof value !== 'string') return value;
  try {
    return parseIso(value);
  } catch {
    return value;
  }
}

export abstract class BaseRangeDto<TValue> extends BaseDto {
  abstract from?: TValue;
  abstract to?: TValue;

  static override validate<T extends BaseDto>(this: ClassConstructor<T>, plain: object): T {
    const instance = BaseDto.validate.call(this, plain) as T;
    (instance as unknown as BaseRangeDto<unknown>).checkRange();
    return instance;
  }

  protected isInverted(from: TValue, to: TValue): boolean {
    return from > to;
  }

  protected checkRange(): void {
    const { from, to } = this;
    if (from !== undefined && from !== null && to !== undefined && to !== null && this.isInverted(from, to)) {
      throw new OutOfRangeError({ fieldName: 'from' });
    }
  }
}

export class IntegerRangeDto extends BaseRangeDto<number> {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  from?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  to?: number;
}

export class DecimalRangeDto extends BaseRangeDto<string> {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'number' ? String(value) : value))
  @IsNumberString()
  from?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'number' ? String(value) : value))
  @IsNumberString()
  to?: string;

  protected override isInverted(from: string, to: string): boolean {
    return compareDecimals(from, to) > 0;
  }
}

export class DateRangeDto extends BaseRangeDto<Date> {
  @IsOptional()
  @Transform(toDate)
  @IsDate()
  from?: Date;

  @IsOptional()
  @Transform(toDate)
  @IsDate()
  to?: Date;
}

export class DatetimeRangeDto extends BaseRangeDto<Date> {
  @IsOptional()
  @Transform(toDate)
  @IsDate()
  from?: Date;

  @IsOptional()
  @Transform(toDate)
  @IsDate()
  to?: Date;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export class DatetimeIntervalRangeDto extends BaseRangeDto<Date> {
  static MAX_ITEMS = 100;

  static RANGE_SIZE_LIMITS: Readonly<Record<TimeIntervalUnitType, number>> = {
    [TimeIntervalUnitType.Seconds]: 2 * DAY,
    [TimeIntervalUnitType.Minutes]: 7 * DAY,
    [TimeIntervalUnitType.Hours]: 30 * DAY,
    [TimeIntervalUnitType.Days]: 365 * DAY,
    [TimeIntervalUnitType.Weeks]: 365 * 2 * DAY,
    [TimeIntervalUnitType.Months]: 365 * 5 * DAY,
    [TimeIntervalUnitType.Year]: 365 * 10 * DAY,
  };

  static TO_AGE_LIMITS: Readonly<Record<TimeIntervalUnitType, number>> = {
    [TimeIntervalUnitType.Seconds]: 2 * DAY,
    [TimeIntervalUnitType.Minutes]: 7 * DAY,
    [TimeIntervalUnitType.Hours]: 30 * DAY,
    [TimeIntervalUnitType.Days]: 365 * 5 * DAY,
    [TimeIntervalUnitType.Weeks]: 365 * 10 * DAY,
    [TimeIntervalUnitType.Months]: 365 * 20 * DAY,
    [TimeIntervalUnitType.Year]: 365 * 50 * DAY,
  };

  static INTERVAL_TO_MILLISECONDS: Readonly<Record<TimeIntervalUnitType, number>> = {
    [TimeIntervalUnitType.Seconds]: SECOND,
    [TimeIntervalUnitType.Minutes]: MINUTE,
    [TimeIntervalUnitType.Hours]: HOUR,
    [TimeIntervalUnitType.Days]: DAY,
    [TimeIntervalUnitType.Weeks]: 7 * DAY,
    [TimeIntervalUnitType.Months]: 30 * DAY,
    [TimeIntervalUnitType.Year]: 365 * DAY,
  };

  @Transform(toDate)
  @IsDate()
  from!: Date;

  @Transform(toDate)
  @IsDate()
  to!: Date;

  @IsEnum(TimeIntervalUnitType)
  interval!: TimeIntervalUnitType;

  protected override checkRange(): void {
    super.checkRange();
    const limits = this.constructor as typeof DatetimeIntervalRangeDto;
    const size = this.to.getTime() - this.from.getTime();
    if (size > limits.RANGE_SIZE_LIMITS[this.interval]) throw new OutOfRangeError({ fieldName: 'rangeSize' });
    if (this.to.getTime() < Date.now() - limits.TO_AGE_LIMITS[this.interval]) {
      throw new OutOfRangeError({ fieldName: 'to' });
    }
    const intervals = Math.trunc(size / limits.INTERVAL_TO_MILLISECONDS[this.interval]) + 1;
    if (intervals > limits.MAX_ITEMS) throw new OutOfRangeError({ fieldName: 'intervalCount' });
  }
}
