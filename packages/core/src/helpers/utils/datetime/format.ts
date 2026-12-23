import { InvalidDateError } from '../../../models/errors/validation.errors.js';

export const DEFAULT_DATETIME_FORMAT = '%Y-%m-%dT%H:%M:%S.%f';

const ISO = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2})(?::(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?)?(Z|[+-]\d{2}(?::?\d{2})?)?)?$/;

const DIRECTIVES: Readonly<Record<string, string>> = {
  Y: '(?<year>\\d{4})',
  m: '(?<month>\\d{1,2})',
  d: '(?<day>\\d{1,2})',
  H: '(?<hour>\\d{1,2})',
  M: '(?<minute>\\d{1,2})',
  S: '(?<second>\\d{1,2})',
  f: '(?<fraction>\\d{1,6})',
  z: '(?<offset>Z|[+-]\\d{2}:?\\d{2})',
};

type Fields = Partial<Record<'year' | 'month' | 'day' | 'hour' | 'minute' | 'second' | 'fraction' | 'offset', string>>;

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

export function parseWithFormat(value: string, format: string): Date {
  const pattern = format
    .split(/(%.)/)
    .map((part) => {
      const directive = part.startsWith('%') ? DIRECTIVES[part.charAt(1)] : undefined;
      return directive ?? part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('');
  const match = new RegExp(`^${pattern}$`).exec(value);
  if (match === null) throw new InvalidDateError({ value, format });
  return build((match.groups ?? {}) as Fields, value);
}

export function formatDate(date: Date, format: string): string {
  const pad = (value: number, width = 2): string => String(value).padStart(width, '0');
  const values: Readonly<Record<string, () => string>> = {
    Y: () => pad(date.getUTCFullYear(), 4),
    m: () => pad(date.getUTCMonth() + 1),
    d: () => pad(date.getUTCDate()),
    H: () => pad(date.getUTCHours()),
    M: () => pad(date.getUTCMinutes()),
    S: () => pad(date.getUTCSeconds()),
    f: () => pad(date.getUTCMilliseconds() * 1000, 6),
    z: () => '+0000',
    '%': () => '%',
  };
  return format.replace(/%(.)/g, (match, directive: string) => values[directive]?.() ?? match);
}
