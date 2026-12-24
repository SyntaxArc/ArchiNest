import { describe, expect, it } from 'vitest';
import { InvalidDateError, InvalidFormatError } from '../../../models/errors/validation.errors.js';
import { DatetimeUtils } from './datetime.utils.js';

const MOMENT = new Date('2024-03-05T15:07:09.120Z');

const format = (pattern: string, date = MOMENT): string => DatetimeUtils.getStringDatetimeFromDatetime(date, pattern);
const parse = (value: string, pattern: string): string =>
  DatetimeUtils.getDatetimeFromStringDatetime(value, pattern).toISOString();

describe('date formats', () => {
  it.each([
    ['%Y-%m-%d', '2024-03-05'],
    ['%y %j', '24 065'],
    ['%B %b', 'March Mar'],
    ['%A %a %w', 'Tuesday Tue 2'],
    ['%I:%M %p', '03:07 PM'],
    ['%c', 'Tue Mar 05 15:07:09 2024'],
    ['%x %X', '03/05/24 15:07:09'],
    ['%f %z %Z 100%%', '120000 +0000 UTC 100%'],
  ])('writes %s', (pattern, expected) => {
    expect(format(pattern)).toBe(expected);
  });

  it('writes midnight and noon as 12', () => {
    expect(format('%I %p', new Date('2024-01-01T00:00:00Z'))).toBe('12 AM');
    expect(format('%I %p', new Date('2024-01-01T12:00:00Z'))).toBe('12 PM');
  });

  it.each([
    ['5 march 2024', '%d %B %Y', '2024-03-05T00:00:00.000Z'],
    ['Tue, 05 Mar 24', '%a, %d %b %y', '2024-03-05T00:00:00.000Z'],
    ['01/02/69', '%d/%m/%y', '1969-02-01T00:00:00.000Z'],
    ['2024 060', '%Y %j', '2024-02-29T00:00:00.000Z'],
    ['12:30 AM', '%I:%M %p', '1900-01-01T00:30:00.000Z'],
    ['12:30 pm', '%I:%M %p', '1900-01-01T12:30:00.000Z'],
    ['Tue Mar 05 15:07:09 2024', '%c', '2024-03-05T15:07:09.000Z'],
    ['2024-03-05 10:00 +0330', '%Y-%m-%d %H:%M %z', '2024-03-05T06:30:00.000Z'],
  ])('reads %j with %s', (value, pattern, expected) => {
    expect(parse(value, pattern)).toBe(expected);
  });

  it.each([
    ['2023 366', '%Y %j'],
    ['2024 000', '%Y %j'],
    ['13:00 PM', '%I:%M %p'],
    ['Foo 2024', '%B %Y'],
  ])('rejects %j for %s', (value, pattern) => {
    expect(() => parse(value, pattern)).toThrow(InvalidDateError);
  });

  it('names an unknown directive', () => {
    expect(() => format('%Y %q')).toThrow(InvalidFormatError);
    expect(() => parse('2024', '%q')).toThrow('Unknown date directive "%q"');
  });
});
