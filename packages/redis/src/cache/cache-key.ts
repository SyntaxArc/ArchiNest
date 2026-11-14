import { createHash } from 'node:crypto';

export interface CacheKeyOptions {
  separator?: string;
  maxPartLength?: number;
}

const DEFAULT_SEPARATOR = ':';
const DEFAULT_MAX_PART_LENGTH = 128;
const DIGEST_LENGTH = 16;

export function stableStringify(value: unknown): string {
  return JSON.stringify(value, (_key, nested: unknown) => {
    if (typeof nested === 'bigint') return `${nested}n`;
    if (nested instanceof Map) return Object.fromEntries([...nested].sort(([a], [b]) => String(a).localeCompare(String(b))));
    if (nested instanceof Set) return [...nested].map(String).sort();
    if (nested !== null && typeof nested === 'object' && !Array.isArray(nested) && !(nested instanceof Date)) {
      const record = nested as Record<string, unknown>;
      return Object.fromEntries(Object.keys(record).sort().map((name) => [name, record[name]]));
    }
    return nested;
  });
}

function digest(text: string): string {
  return createHash('sha1').update(text).digest('hex').slice(0, DIGEST_LENGTH);
}

function partToText(part: unknown, maxPartLength: number): string {
  if (part === null) return 'null';
  if (part === undefined) return 'undefined';
  switch (typeof part) {
    case 'string':
      return part.length > maxPartLength ? `h-${digest(part)}` : part;
    case 'number':
    case 'bigint':
    case 'boolean':
      return String(part);
    case 'symbol':
    case 'function':
      return `h-${digest(String(part.toString()))}`;
    default:
      return part instanceof Date ? part.toISOString() : `h-${digest(stableStringify(part))}`;
  }
}

export function buildCacheKey(namespace: string, parts: readonly unknown[], options: CacheKeyOptions = {}): string {
  const separator = options.separator ?? DEFAULT_SEPARATOR;
  const maxPartLength = options.maxPartLength ?? DEFAULT_MAX_PART_LENGTH;
  return [namespace, ...parts.map((part) => partToText(part, maxPartLength))].join(separator);
}

export type CacheKeyBuilder = (...parts: unknown[]) => string;

export function cacheKeyBuilder(namespace: string, options: CacheKeyOptions = {}): CacheKeyBuilder {
  return (...parts) => buildCacheKey(namespace, parts, options);
}
