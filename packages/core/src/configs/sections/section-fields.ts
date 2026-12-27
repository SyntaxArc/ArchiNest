import { parseObject, parsePairs } from '../config-tree.js';

const TRUE_WORDS: readonly string[] = ['true', '1', 'yes', 'on'];
const FALSE_WORDS: readonly string[] = ['false', '0', 'no', 'off'];

export function hideFields<T extends object>(target: T, fields: readonly (keyof T & string)[]): void {
  for (const field of fields) {
    Object.defineProperty(target, field, { value: target[field], writable: true, enumerable: false, configurable: true });
  }
}

function parseBoolean(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const normalized = value.trim().toLowerCase();
  if (normalized === '') return undefined;
  if (TRUE_WORDS.includes(normalized)) return true;
  return FALSE_WORDS.includes(normalized) ? false : value;
}

export function defineOptionalBoolean<T extends object>(target: T, field: keyof T & string): void {
  let current: unknown = target[field];
  Object.defineProperty(target, field, {
    get: () => current,
    set: (value: unknown) => {
      current = parseBoolean(value);
    },
    enumerable: true,
    configurable: true,
  });
}

export function defineOptionalNumber<T extends object>(target: T, field: keyof T & string): void {
  let current: unknown = target[field];
  Object.defineProperty(target, field, {
    get: () => current,
    set: (value: unknown) => {
      if (typeof value !== 'string') current = value;
      else current = value.trim() === '' ? undefined : Number(value);
    },
    enumerable: true,
    configurable: true,
  });
}

function parseRecord(value: string): unknown {
  return parseObject(value) ?? parsePairs(value) ?? value;
}

export function defineOptionalRecord<T extends object>(target: T, field: keyof T & string, enumerable = true): void {
  let current: unknown = target[field];
  Object.defineProperty(target, field, {
    get: () => current,
    set: (value: unknown) => {
      current = typeof value === 'string' ? parseRecord(value) : value;
    },
    enumerable,
    configurable: true,
  });
}

export function defineNormalized<T extends object>(target: T, field: keyof T & string, normalize: (value: string) => string): void {
  let current: unknown = target[field];
  Object.defineProperty(target, field, {
    get: () => current,
    set: (value: unknown) => {
      current = typeof value === 'string' ? normalize(value) : value;
    },
    enumerable: true,
    configurable: true,
  });
}

export function defineNumberList<T extends object>(target: T, field: keyof T & string): void {
  let current: unknown = target[field];
  Object.defineProperty(target, field, {
    get: () => current,
    set: (value: unknown) => {
      current = Array.isArray(value) ? value.map(Number) : value;
    },
    enumerable: true,
    configurable: true,
  });
}

function parseStringList(value: string): unknown {
  const text = value.trim();
  if (!text.startsWith('[')) return text.split(',').map((item) => item.trim()).filter((item) => item !== '');
  try {
    const parsed: unknown = JSON.parse(text);
    return Array.isArray(parsed) && parsed.every((item) => typeof item === 'string') ? parsed : value;
  } catch {
    return value;
  }
}

export function defineOptionalStringList<T extends object>(target: T, field: keyof T & string): void {
  let current: unknown = target[field];
  Object.defineProperty(target, field, {
    get: () => current,
    set: (value: unknown) => {
      current = typeof value === 'string' ? parseStringList(value) : value;
    },
    enumerable: true,
    configurable: true,
  });
}

const textFields = new WeakMap<object, Set<string>>();

export function acceptsText(target: object, field: string): boolean {
  return textFields.get(target)?.has(field) ?? false;
}

export function defineBooleanOrText<T extends object>(target: T, field: keyof T & string): void {
  textFields.set(target, (textFields.get(target) ?? new Set<string>()).add(field));
  let current: unknown = target[field];
  Object.defineProperty(target, field, {
    get: () => current,
    set: (value: unknown) => {
      const parsed = parseBoolean(value);
      current = parsed === undefined ? current : parsed;
    },
    enumerable: true,
    configurable: true,
  });
}

export function atLeast(prefix: string, section: object, minimums: Readonly<Record<string, number>>): string[] {
  return Object.entries(minimums).flatMap(([field, minimum]) => {
    const value = (section as Record<string, unknown>)[field];
    if (value === undefined || (Number.isInteger(value) && (value as number) >= minimum)) return [];
    return [`${prefix}__${field} must be an integer of at least ${minimum}`];
  });
}

export function above(prefix: string, section: object, fields: readonly string[], minimum = 0): string[] {
  return fields.flatMap((field) => {
    const value = (section as Record<string, unknown>)[field];
    return value === undefined || (typeof value === 'number' && value > minimum) ? [] : [`${prefix}__${field} must be greater than ${minimum}`];
  });
}

export function setTogether(prefix: string, section: object, first: string, second: string): string[] {
  const values = section as Record<string, unknown>;
  return (values[first] === '') === (values[second] === '') ? [] : [`${prefix}__${first} and ${prefix}__${second} must be set together`];
}
