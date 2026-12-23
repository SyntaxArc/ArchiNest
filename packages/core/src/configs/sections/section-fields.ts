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

const optionalLists = new WeakMap<object, Set<string>>();

export function isOptionalStringList(target: object, field: string): boolean {
  return optionalLists.get(target)?.has(field) ?? false;
}

export function defineOptionalStringList<T extends object>(target: T, field: keyof T & string): void {
  optionalLists.set(target, (optionalLists.get(target) ?? new Set<string>()).add(field));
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
