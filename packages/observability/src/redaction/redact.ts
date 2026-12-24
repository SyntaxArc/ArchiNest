import { DEFAULT_REDACT_FIELDS } from '@archinest/core';

export interface RedactionOptions {
  fields?: readonly string[];
  censor?: string;
  maxDepth?: number;
}

export const DEFAULT_CENSOR = '***';
const DEFAULT_MAX_DEPTH = 8;

function comparable(name: string): string {
  return name.toLowerCase().replaceAll(/[_-]/g, '');
}

export function isSensitiveKey(key: string, fields: readonly string[] = DEFAULT_REDACT_FIELDS): boolean {
  const candidate = comparable(key);
  return fields.map(comparable).some((field) => field !== '' && candidate.includes(field));
}

function hasJsonForm(value: object): value is { toJSON(): unknown } {
  return 'toJSON' in value && typeof value.toJSON === 'function';
}

function walk(value: unknown, fields: readonly string[], censor: string, depth: number, seen: WeakSet<object>): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return '[Circular]';
  if (depth <= 0) return '[Truncated]';
  seen.add(value);
  try {
    if (Array.isArray(value)) return value.map((item) => walk(item, fields, censor, depth - 1, seen));
    if (value instanceof Error) {
      const copy: Record<string, unknown> = { type: value.name, message: value.message };
      if (value.stack !== undefined) copy['stack'] = value.stack;
      if (value.cause !== undefined) copy['cause'] = walk(value.cause, fields, censor, depth - 1, seen);
      for (const key of Object.keys(value)) {
        copy[key] = isSensitiveKey(key, fields) ? censor : walk((value as unknown as Record<string, unknown>)[key], fields, censor, depth - 1, seen);
      }
      return copy;
    }
    if (value instanceof Date) return value;
    if (hasJsonForm(value)) return walk(value.toJSON(), fields, censor, depth - 1, seen);
    if (value instanceof Set) return [...value].map((item) => walk(item, fields, censor, depth - 1, seen));
    const entries = value instanceof Map ? [...value].map(([key, item]) => [String(key), item] as const) : Object.entries(value);
    const result: Record<string, unknown> = {};
    for (const [key, item] of entries) {
      result[key] = isSensitiveKey(key, fields) ? censor : walk(item, fields, censor, depth - 1, seen);
    }
    return result;
  } finally {
    seen.delete(value);
  }
}

export function redactSensitive<T>(value: T, options: RedactionOptions = {}): T {
  return walk(
    value,
    options.fields ?? DEFAULT_REDACT_FIELDS,
    options.censor ?? DEFAULT_CENSOR,
    options.maxDepth ?? DEFAULT_MAX_DEPTH,
    new WeakSet(),
  ) as T;
}

export function redactHeaders(
  headers: Readonly<Record<string, unknown>>,
  options: RedactionOptions = {},
): Record<string, unknown> {
  return redactSensitive({ ...headers }, options);
}

export function redactUrl(url: string, options: RedactionOptions = {}): string {
  const fields = options.fields ?? DEFAULT_REDACT_FIELDS;
  const censor = options.censor ?? DEFAULT_CENSOR;
  const queryStart = url.indexOf('?');
  if (queryStart === -1) return url;
  const base = url.slice(0, queryStart);
  const query = url
    .slice(queryStart + 1)
    .split('&')
    .map((pair) => {
      const separator = pair.indexOf('=');
      if (separator === -1) return pair;
      const key = pair.slice(0, separator);
      let decoded = key;
      try {
        decoded = decodeURIComponent(key);
      } catch {
        decoded = key;
      }
      return isSensitiveKey(decoded, fields) ? `${key}=${censor}` : pair;
    })
    .join('&');
  return `${base}?${query}`;
}
