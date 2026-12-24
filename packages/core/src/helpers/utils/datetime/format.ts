import { InvalidDateError, InvalidFormatError } from '../../../models/errors/validation.errors.js';

export const DEFAULT_DATETIME_FORMAT = '%Y-%m-%dT%H:%M:%S.%f';

const ISO = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2})(?::(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?)?(Z|[+-]\d{2}(?::?\d{2})?)?)?$/;

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
const DAY_MS = 86_400_000;

const COMPOSITES: Readonly<Record<string, string>> = {
  c: '%a %b %d %H:%M:%S %Y',
  x: '%m/%d/%y',
  X: '%H:%M:%S',
};

function short(names: readonly string[]): string[] {
  return names.map((name) => name.slice(0, 3));
}

const PATTERNS: Readonly<Record<string, string>> = {
  Y: '(?<year>\\d{4})',
  y: '(?<shortYear>\\d{2})',
  m: '(?<month>\\d{1,2})',
  B: `(?<monthName>${MONTHS.join('|')})`,
  b: `(?<monthName>${short(MONTHS).join('|')})`,
  d: '(?<day>\\d{1,2})',
  j: '(?<yearDay>\\d{1,3})',
  A: `(?:${WEEKDAYS.join('|')})`,
  a: `(?:${short(WEEKDAYS).join('|')})`,
  w: '[0-6]',
  H: '(?<hour>\\d{1,2})',
  I: '(?<halfDayHour>\\d{1,2})',
  p: '(?<period>AM|PM)',
  M: '(?<minute>\\d{1,2})',
  S: '(?<second>\\d{1,2})',
  f: '(?<fraction>\\d{1,6})',
  z: '(?<offset>Z|[+-]\\d{2}:?\\d{2})',
  Z: '(?:UTC|GMT)',
  '%': '%',
};

type Fields = Partial<Record<'year' | 'month' | 'day' | 'hour' | 'minute' | 'second' | 'fraction' | 'offset', string>>;

type ParsedFields = Fields & Partial<Record<'shortYear' | 'monthName' | 'yearDay' | 'halfDayHour' | 'period', string>>;

function expandComposites(format: string): string {
  return format.replace(/%(.)/g, (directive, name: string) => COMPOSITES[name] ?? directive);
}

function unknownDirective(directive: string, format: string): InvalidFormatError {
  return new InvalidFormatError({ directive, format }, { message: `Unknown date directive "${directive}"` });
}

function offsetMinutes(offset: string | undefined): number {
  if (offset === undefined || offset === 'Z') return 0;
  const digits = offset.slice(1).replace(':', '');
  const minutes = Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4) || '0');
  return offset.startsWith('-') ? -minutes : minutes;
}

function build(fields: Fields, source: string): Date {
  const year = Number(fields.year ?? 1900);
  const month = Number(fields.month ?? 1);
  const day = Number(fields.day ?? 1);
  const hour = Number(fields.hour ?? 0);
  const minute = Number(fields.minute ?? 0);
  const second = Number(fields.second ?? 0);
  const milliseconds = Number((fields.fraction ?? '').padEnd(3, '0').slice(0, 3));
  const date = new Date(Date.UTC(2000, 0, 1, hour, minute, second, milliseconds));
  date.setUTCFullYear(year, month - 1, day);
  const isReal = date.getUTCMonth() === month - 1 && date.getUTCDate() === day && hour < 24 && minute < 60 && second < 60;
  if (!isReal) throw new InvalidDateError({ value: source });
  return new Date(date.getTime() - offsetMinutes(fields.offset) * 60_000);
}

export function parseIso(value: string): Date {
  const match = ISO.exec(value);
  if (match === null) throw new InvalidDateError({ value });
  const [, year, month, day, hour, minute, second, fraction, offset] = match;
  return build({ year, month, day, hour, minute, second, fraction, offset } as Fields, value);
}

function fullYear(shortYear: string): string {
  return String(Number(shortYear) + (Number(shortYear) < 69 ? 2000 : 1900));
}

function hourOfDay(hour: string, period: string | undefined, source: string): string {
  const value = Number(hour);
  if (value < 1 || value > 12) throw new InvalidDateError({ value: source });
  return String((value % 12) + (period?.toUpperCase() === 'PM' ? 12 : 0));
}

function dayOfYear(year: string | undefined, yearDay: string, source: string): Fields {
  const start = Date.parse(`${year ?? '1900'}-01-01T00:00:00Z`);
  const date = new Date(start + (Number(yearDay) - 1) * DAY_MS);
  if (Number(yearDay) < 1 || date.getUTCFullYear() !== new Date(start).getUTCFullYear()) {
    throw new InvalidDateError({ value: source });
  }
  return { month: String(date.getUTCMonth() + 1), day: String(date.getUTCDate()) };
}

function resolveFields(parsed: ParsedFields, source: string): Fields {
  const { shortYear, monthName, yearDay, halfDayHour, period, ...fields } = parsed;
  if (shortYear !== undefined) fields.year = fullYear(shortYear);
  if (monthName !== undefined) {
    const prefix = monthName.slice(0, 3).toLowerCase();
    fields.month = String(MONTHS.findIndex((name) => name.toLowerCase().startsWith(prefix)) + 1);
  }
  if (halfDayHour !== undefined) fields.hour = hourOfDay(halfDayHour, period, source);
  return yearDay === undefined ? fields : { ...dayOfYear(fields.year, yearDay, source), ...fields };
}

export function parseWithFormat(value: string, format: string): Date {
  const pattern = expandComposites(format)
    .split(/(%.)/)
    .map((part) => {
      if (!part.startsWith('%')) return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
      const directive = PATTERNS[part.charAt(1)];
      if (directive === undefined) throw unknownDirective(part, format);
      return directive;
    })
    .join('');
  const match = new RegExp(`^${pattern}$`, 'i').exec(value);
  if (match === null) throw new InvalidDateError({ value, format });
  return build(resolveFields({ ...match.groups } as ParsedFields, value), value);
}

export function formatDate(date: Date, format: string): string {
  const pad = (value: number, width = 2): string => String(value).padStart(width, '0');
  const month = MONTHS[date.getUTCMonth()] ?? '';
  const weekday = WEEKDAYS[date.getUTCDay()] ?? '';
  const values: Readonly<Record<string, () => string>> = {
    Y: () => pad(date.getUTCFullYear(), 4),
    y: () => pad(date.getUTCFullYear() % 100),
    m: () => pad(date.getUTCMonth() + 1),
    B: () => month,
    b: () => month.slice(0, 3),
    d: () => pad(date.getUTCDate()),
    j: () => pad(Math.floor((date.getTime() - Date.UTC(date.getUTCFullYear(), 0, 1)) / DAY_MS) + 1, 3),
    A: () => weekday,
    a: () => weekday.slice(0, 3),
    w: () => String(date.getUTCDay()),
    H: () => pad(date.getUTCHours()),
    I: () => pad(date.getUTCHours() % 12 || 12),
    p: () => (date.getUTCHours() < 12 ? 'AM' : 'PM'),
    M: () => pad(date.getUTCMinutes()),
    S: () => pad(date.getUTCSeconds()),
    f: () => pad(date.getUTCMilliseconds() * 1000, 6),
    z: () => '+0000',
    Z: () => 'UTC',
    '%': () => '%',
  };
  return expandComposites(format).replace(/%(.)/g, (directive, name: string) => {
    const value = values[name];
    if (value === undefined) throw unknownDirective(directive, format);
    return value();
  });
}
