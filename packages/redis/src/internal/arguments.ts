import type { RedisValue, ScanOptions } from '../ports/redis.types.js';
import type { SetOptions } from '../resources/strings/strings.types.js';

export function asArray<T>(value: T | T[]): T[] {
  return Array.isArray(value) ? value : [value];
}

export function scanArguments(options: ScanOptions): string[] {
  const args: string[] = [];
  if (options.match !== undefined) args.push('MATCH', options.match);
  if (options.count !== undefined) args.push('COUNT', String(options.count));
  if (options.type !== undefined) args.push('TYPE', options.type);
  return args;
}

export function wire(value: RedisValue): string | Buffer {
  return Buffer.isBuffer(value) ? value : String(value);
}

export function wireFields(mapping: Record<string, RedisValue>): Record<string, string | Buffer> {
  return Object.fromEntries(Object.entries(mapping).map(([field, value]) => [field, wire(value)]));
}

export function setArguments(options: SetOptions): (string | number)[] {
  const args: (string | number)[] = [];
  if (options.ex !== undefined) args.push('EX', options.ex);
  if (options.px !== undefined) args.push('PX', options.px);
  if (options.exat !== undefined) args.push('EXAT', options.exat);
  if (options.pxat !== undefined) args.push('PXAT', options.pxat);
  if (options.nx === true) args.push('NX');
  if (options.xx === true) args.push('XX');
  if (options.keepTtl === true) args.push('KEEPTTL');
  if (options.get === true) args.push('GET');
  return args;
}
