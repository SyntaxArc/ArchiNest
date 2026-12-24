import { InvalidArgumentError } from '@archinest/core';
import { fitsLong, longOf } from './long.js';
import { WELL_KNOWN_TYPES } from './well-known.js';

interface ReflectedType {
  readonly fullName?: string;
  readonly fields?: Readonly<Record<string, ReflectedField>>;
  readonly values?: Readonly<Record<string, number>>;
}

interface ReflectedField {
  readonly type: string;
  readonly repeated: boolean;
  readonly map: boolean;
  readonly resolvedType: ReflectedType | null;
  resolve(): unknown;
}

type Convert = (field: ReflectedField, value: unknown) => unknown;

const LONG_TYPES: ReadonlySet<string> = new Set(['int64', 'uint64', 'sint64', 'fixed64', 'sfixed64']);
const NULLABLE_TYPES: ReadonlySet<string> = new Set(['.google.protobuf.Value', '.google.protobuf.NullValue']);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function eachValue(field: ReflectedField, value: unknown, convert: Convert): unknown {
  if (field.repeated) return Array.isArray(value) ? value.map((item) => convert(field, item)) : value;
  if (!field.map) return convert(field, value);
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, convert(field, item)]));
}

function scalarToWire(field: ReflectedField, value: unknown): unknown {
  const type = field.resolvedType;
  if (type !== null) {
    const mapping = WELL_KNOWN_TYPES.get(type.fullName ?? '');
    if (mapping !== undefined) return mapping.toMessage(value);
    if (type.values === undefined) return isObject(value) ? toWireValues(type, value) : value;
    return typeof value === 'string' && Object.hasOwn(type.values, value) ? type.values[value] : value;
  }
  const unsigned = field.type === 'uint64' || field.type === 'fixed64';
  const isLong = LONG_TYPES.has(field.type) && typeof value === 'string' && fitsLong(value, unsigned);
  return isLong ? longOf(BigInt(value), unsigned) : value;
}

export function toWireValues(type: ReflectedType, plain: Record<string, unknown>): Record<string, unknown> {
  const wire: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(plain)) {
    const field = type.fields !== undefined && Object.hasOwn(type.fields, name) ? type.fields[name] : undefined;
    if (field === undefined) throw new InvalidArgumentError({ detail: `${type.fullName?.slice(1)}: unknown field ${name}` });
    field.resolve();
    if (value === null && !NULLABLE_TYPES.has(field.resolvedType?.fullName ?? '')) continue;
    wire[name] = eachValue(field, value, scalarToWire);
  }
  return wire;
}

function scalarFromWire(field: ReflectedField, value: unknown): unknown {
  const type = field.resolvedType;
  if (type === null || !isObject(value)) return value;
  const mapping = WELL_KNOWN_TYPES.get(type.fullName ?? '');
  return mapping === undefined ? fromWireValues(type, value) : mapping.toJson(value);
}

export function fromWireValues(type: ReflectedType, wire: Record<string, unknown>): Record<string, unknown> {
  const plain = { ...wire };
  for (const [name, field] of Object.entries(type.fields ?? {})) {
    const value = plain[name];
    if (value === undefined || value === null) continue;
    field.resolve();
    plain[name] = eachValue(field, value, scalarFromWire);
  }
  return plain;
}
