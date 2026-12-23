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
