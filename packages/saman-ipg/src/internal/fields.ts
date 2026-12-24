import { InternalError } from '@archinest/core';

export type JsonObject = Record<string, unknown>;

export function objectOf(value: unknown): JsonObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new InternalError();
  return value as JsonObject;
}

function field<T>(data: JsonObject, name: string, matches: (value: unknown) => value is T): T | undefined {
  const value = data[name];
  if (value === undefined || value === null) return undefined;
  if (!matches(value)) throw new InternalError();
  return value;
}

export function textField(data: JsonObject, name: string): string | undefined {
  return field(data, name, (value): value is string => typeof value === 'string');
}

export function integerField(data: JsonObject, name: string): number | undefined {
  const value = data[name];
  const sent = typeof value === 'string' && /^-?\d+$/.test(value) ? { [name]: Number(value) } : data;
  return field(sent, name, (entry): entry is number => Number.isSafeInteger(entry));
}

export function booleanField(data: JsonObject, name: string): boolean | undefined {
  return field(data, name, (value): value is boolean => typeof value === 'boolean');
}
