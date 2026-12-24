import { InvalidArgumentError } from '@archinest/core';
import { bigIntOf, fitsLong, longOf } from './long.js';

export interface JsonMapping {
  toMessage(json: unknown): unknown;
  toJson(message: Record<string, unknown>): unknown;
}

const TIMESTAMP = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?(Z|[+-]\d\d:\d\d)$/;
const DURATION = /^(-?)(\d{1,12})(?:\.(\d{1,9}))?s$/;
const TIMESTAMP_SECONDS = { min: -62_135_596_800n, max: 253_402_300_799n };
const DURATION_SECONDS = 315_576_000_000n;

function invalid(kind: string, value: unknown): InvalidArgumentError {
  return new InvalidArgumentError({ detail: `invalid ${kind}: ${JSON.stringify(value)}` });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fraction(nanos: number): string {
  if (nanos === 0) return '';
  const digits = String(nanos).padStart(9, '0');
  return `.${digits.replace(/(?:000){1,2}$/, '')}`;
}

function timeOf(json: unknown): { seconds: object; nanos: number } {
  const match = typeof json === 'string' ? TIMESTAMP.exec(json) : null;
  const [, local = '', digits = '', offset = ''] = match ?? [];
  const wall = Date.parse(`${local}Z`);
  const instant = Date.parse(`${local}${offset}`);
  if (Number.isNaN(instant) || new Date(wall).toISOString().slice(0, 19) !== local) throw invalid('Timestamp', json);
  const seconds = BigInt(instant / 1000);
  if (seconds < TIMESTAMP_SECONDS.min || seconds > TIMESTAMP_SECONDS.max) throw invalid('Timestamp', json);
  return { seconds: longOf(seconds, false), nanos: Number(digits.padEnd(9, '0')) };
}

function timeText(message: Record<string, unknown>): string {
  const seconds = bigIntOf(message['seconds']);
  const nanos = Number(message['nanos'] ?? 0);
  if (seconds < TIMESTAMP_SECONDS.min || seconds > TIMESTAMP_SECONDS.max || nanos < 0 || nanos > 999_999_999) {
    throw invalid('Timestamp', { seconds: String(seconds), nanos });
  }
  return `${new Date(Number(seconds) * 1000).toISOString().slice(0, 19)}${fraction(nanos)}Z`;
}

function durationOf(json: unknown): { seconds: object; nanos: number } {
  const match = typeof json === 'string' ? DURATION.exec(json) : null;
  if (match === null) throw invalid('Duration', json);
  const [, sign, whole = '', digits = ''] = match;
  const direction = sign === '-' ? -1 : 1;
  const seconds = BigInt(whole);
  if (seconds > DURATION_SECONDS) throw invalid('Duration', json);
  const nanos = Number(digits.padEnd(9, '0'));
  return { seconds: longOf(BigInt(direction) * seconds, false), nanos: nanos === 0 ? 0 : direction * nanos };
}

function durationText(message: Record<string, unknown>): string {
  const seconds = bigIntOf(message['seconds']);
  const nanos = Number(message['nanos'] ?? 0);
  const whole = seconds < 0n ? -seconds : seconds;
  if (whole > DURATION_SECONDS || Math.abs(nanos) > 999_999_999) throw invalid('Duration', { seconds: String(seconds), nanos });
  const sign = seconds < 0n || nanos < 0 ? '-' : '';
  return `${sign}${whole}${fraction(Math.abs(nanos))}s`;
}

function valueOf(json: unknown): Record<string, unknown> {
  if (json === null) return { nullValue: 0 };
  if (typeof json === 'number') return { numberValue: json };
  if (typeof json === 'string') return { stringValue: json };
  if (typeof json === 'boolean') return { boolValue: json };
  if (Array.isArray(json)) return { listValue: listOf(json) };
  return { structValue: structOf(json) };
}

function structOf(json: unknown): { fields: Record<string, unknown> } {
  if (!isObject(json)) throw invalid('Struct', json);
  return { fields: Object.fromEntries(Object.entries(json).map(([key, item]) => [key, valueOf(item)])) };
}

function listOf(json: unknown): { values: unknown[] } {
  if (!Array.isArray(json)) throw invalid('ListValue', json);
  return { values: json.map(valueOf) };
}

function valueJson(message: Record<string, unknown>): unknown {
  for (const key of ['numberValue', 'stringValue', 'boolValue']) {
    if (message[key] !== undefined && message[key] !== null) return message[key];
  }
  if (isObject(message['structValue'])) return structJson(message['structValue']);
  if (isObject(message['listValue'])) return listJson(message['listValue']);
  return null;
}

function structJson(message: Record<string, unknown>): Record<string, unknown> {
  const fields = (message['fields'] ?? {}) as Record<string, Record<string, unknown>>;
  return Object.fromEntries(Object.entries(fields).map(([key, item]) => [key, valueJson(item)]));
}

function listJson(message: Record<string, unknown>): unknown[] {
  return ((message['values'] ?? []) as Record<string, unknown>[]).map(valueJson);
}

function maskOf(json: unknown): { paths: string[] } {
  if (typeof json !== 'string' || json.includes('_')) throw invalid('FieldMask', json);
  const paths = json.split(',').filter((path) => path !== '');
  return { paths: paths.map((path) => path.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)) };
}

function maskText(message: Record<string, unknown>): string {
  const paths = (message['paths'] ?? []) as string[];
  return paths.map((path) => path.replace(/_([a-z])/g, (_match, letter: string) => letter.toUpperCase())).join(',');
}

function wrapper(empty: unknown, toMessage: (json: unknown) => unknown = (json) => json): JsonMapping {
  return {
    toMessage: (json) => ({ value: toMessage(json) }),
    toJson: (message) => message['value'] ?? empty,
  };
}

function longWrapper(unsigned: boolean): JsonMapping {
  const mapping = wrapper('0', (json) => {
    const text = String(json);
    if (!fitsLong(text, unsigned)) throw invalid(unsigned ? 'UInt64Value' : 'Int64Value', json);
    return longOf(BigInt(text), unsigned);
  });
  return { ...mapping, toJson: (message) => String(bigIntOf(message['value'])) };
}

const bytesWrapper: JsonMapping = {
  toMessage: (json) => ({ value: json }),
  toJson: ({ value }) => (value instanceof Uint8Array ? Buffer.from(value).toString('base64') : (value ?? '')),
};

export const WELL_KNOWN_TYPES: ReadonlyMap<string, JsonMapping> = new Map<string, JsonMapping>([
  ['.google.protobuf.Timestamp', { toMessage: timeOf, toJson: timeText }],
  ['.google.protobuf.Duration', { toMessage: durationOf, toJson: durationText }],
  ['.google.protobuf.Struct', { toMessage: structOf, toJson: structJson }],
  ['.google.protobuf.Value', { toMessage: valueOf, toJson: valueJson }],
  ['.google.protobuf.ListValue', { toMessage: listOf, toJson: listJson }],
  ['.google.protobuf.FieldMask', { toMessage: maskOf, toJson: maskText }],
  ['.google.protobuf.DoubleValue', wrapper(0)],
  ['.google.protobuf.FloatValue', wrapper(0)],
  ['.google.protobuf.Int32Value', wrapper(0)],
  ['.google.protobuf.UInt32Value', wrapper(0)],
  ['.google.protobuf.BoolValue', wrapper(false)],
  ['.google.protobuf.StringValue', wrapper('')],
  ['.google.protobuf.BytesValue', bytesWrapper],
  ['.google.protobuf.Int64Value', longWrapper(false)],
  ['.google.protobuf.UInt64Value', longWrapper(true)],
]);
