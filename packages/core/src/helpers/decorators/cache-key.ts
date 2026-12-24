import { BaseDto } from '../../models/dtos/base.dto.js';

const identities = new WeakMap<object, number>();
let lastIdentity = 0;

class UnkeyableArgumentError extends TypeError {}

function identityOf(value: object): string {
  let identity = identities.get(value);
  if (identity === undefined) {
    lastIdentity += 1;
    identity = lastIdentity;
    identities.set(value, identity);
  }
  return `#${identity}`;
}

function isPlainObject(value: object): boolean {
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === null || prototype === Object.prototype;
}

function propertiesKey(value: object, parents: readonly object[]): string {
  const entries = Object.entries(value).map(([name, property]) => `${JSON.stringify(name)}:${keyOf(property, parents)}`);
  return `{${entries.sort().join(',')}}`;
}

function objectKey(value: object, ancestors: readonly object[]): string {
  if (ancestors.includes(value)) throw new UnkeyableArgumentError();
  const parents = [...ancestors, value];
  if (Array.isArray(value)) return `[${Array.from(value, (item) => keyOf(item, parents)).join(',')}]`;
  if (value instanceof Date) return `date:${value.getTime()}`;
  if (value instanceof Uint8Array) return `bytes:${Buffer.from(value).toString('base64')}`;
  if (value instanceof Set) return `set(${Array.from(value, (item) => keyOf(item, parents)).sort().join(',')})`;
  if (value instanceof Map) {
    const entries = Array.from(value, ([name, item]) => `${keyOf(name, parents)}=>${keyOf(item, parents)}`);
    return `map(${entries.sort().join(',')})`;
  }
  if (isPlainObject(value)) return propertiesKey(value, parents);
  if (value instanceof BaseDto) return `${identityOf(value.constructor)}${propertiesKey(value, parents)}`;
  return identityOf(value);
}

function keyOf(value: unknown, ancestors: readonly object[]): string {
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'bigint') return `${value}n`;
  if (typeof value === 'function' || typeof value === 'symbol') throw new UnkeyableArgumentError();
  if (typeof value === 'object' && value !== null) return objectKey(value, ancestors);
  return String(value);
}

export function argumentsKey(args: readonly unknown[]): string | undefined {
  try {
    return keyOf(args, []);
  } catch (error) {
    if (error instanceof UnkeyableArgumentError) return undefined;
    throw error;
  }
}
