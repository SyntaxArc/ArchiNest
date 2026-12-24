import { BaseConfig } from '../../../configs/base.config.js';
import type { DatetimeConfigSection } from '../../../configs/sections/datetime.section.js';
import { ConfigurationError, UnknownError } from '../../../models/errors/system.errors.js';
import { DEFAULT_DATETIME_FORMAT, formatDate, parseIso, parseWithFormat } from './format.js';
import { fetchHolidayStatus } from './holiday-api.js';
import { HolidayCache } from './holiday-cache.js';
import { toJalali } from './jalali.js';
import type { JalaliDate } from './jalali.js';

export interface DatetimeOffset {
  weeks?: number;
  days?: number;
  hours?: number;
  minutes?: number;
  seconds?: number;
  datetimeGiven?: Date;
}

function milliseconds({ weeks = 0, days = 0, hours = 0, minutes = 0, seconds = 0 }: DatetimeOffset): number {
  return ((((weeks * 7 + days) * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000;
}

function calendarDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export class DatetimeUtils {
  static readonly holidayCache = new HolidayCache();

  static convertToJalali(targetDate: Date | string): JalaliDate {
    return toJalali(DatetimeUtils.ensureTimezoneAware(targetDate));
  }

  static async isHolidayInIran(targetDate: Date | string, config: DatetimeConfigSection = BaseConfig.globalConfig().DATETIME): Promise<boolean> {
    const target = DatetimeUtils.ensureTimezoneAware(targetDate);
    const key = calendarDay(target);
    const now = DatetimeUtils.getDatetimeUtcNow();
    const cached = DatetimeUtils.holidayCache.read(key, now);
    if (cached !== undefined) return cached;
    let isHoliday: boolean;
    try {
      isHoliday = await fetchHolidayStatus(toJalali(target), config);
    } catch (error) {
      if (error instanceof ConfigurationError) throw error;
      throw new UnknownError(undefined, { cause: error });
    }
    const ttl = key <= calendarDay(now) ? config.HISTORICAL_CACHE_TTL : config.CACHE_TTL;
    DatetimeUtils.holidayCache.store(key, isHoliday, new Date(now.getTime() + ttl * 1000), now);
    return isHoliday;
  }

  static ensureTimezoneAware(value: Date | string): Date {
    return typeof value === 'string' ? parseIso(value) : value;
  }

  static *daterange(startDate: Date | string, endDate: Date | string): Generator<Date> {
    const first = Date.parse(calendarDay(DatetimeUtils.ensureTimezoneAware(startDate)));
    const last = Date.parse(calendarDay(DatetimeUtils.ensureTimezoneAware(endDate)));
    for (let day = first; day < last; day += 86_400_000) yield new Date(day);
  }

  static getStringDatetimeFromDatetime(value: Date, format = DEFAULT_DATETIME_FORMAT): string {
    return formatDate(value, format);
  }

  static standardizeStringDatetime(dateString: string): string {
    return DatetimeUtils.getStringDatetimeFromDatetime(DatetimeUtils.getDatetimeFromStringDatetime(dateString));
  }

  static getDatetimeFromStringDatetime(dateString: string, format?: string): Date {
    return format === undefined ? parseIso(dateString) : parseWithFormat(dateString, format);
  }

  static getStringDatetimeNow(): string {
    return DatetimeUtils.getStringDatetimeFromDatetime(DatetimeUtils.getDatetimeNow());
  }

  static getDatetimeNow(): Date {
    return new Date();
  }

  static getDatetimeUtcNow(): Date {
    return new Date();
  }

  static getEpochTimeNow(): number {
    return Math.floor(Date.now() / 1000);
  }

  static getDatetimeBeforeGivenDatetimeOrNow(offset: DatetimeOffset = {}): Date {
    return new Date((offset.datetimeGiven ?? DatetimeUtils.getDatetimeNow()).getTime() - milliseconds(offset));
  }

  static getDatetimeAfterGivenDatetimeOrNow(offset: DatetimeOffset = {}): Date {
    return new Date((offset.datetimeGiven ?? DatetimeUtils.getDatetimeNow()).getTime() + milliseconds(offset));
  }
}
