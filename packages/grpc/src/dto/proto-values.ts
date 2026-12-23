interface ReflectedType {
  readonly fieldsArray?: readonly ReflectedField[];
  readonly values?: Readonly<Record<string, number>>;
}

interface ReflectedField {
  readonly name: string;
  readonly type: string;
  readonly repeated: boolean;
  readonly map: boolean;
  readonly resolvedType: ReflectedType | null;
  resolve(): unknown;
}

const LONG_TYPES: ReadonlySet<string> = new Set(['int64', 'uint64', 'sint64', 'fixed64', 'sfixed64']);
const INTEGER = /^-?\d+$/;

function longOf(text: string, unsigned: boolean): { low: number; high: number; unsigned: boolean } {
  const value = BigInt(text);
  return { low: Number(BigInt.asIntN(32, value)), high: Number(BigInt.asIntN(32, value >> 32n)), unsigned };
}

function fits(text: string, unsigned: boolean): boolean {
  const value = BigInt(text);
  return (unsigned ? BigInt.asUintN(64, value) : BigInt.asIntN(64, value)) === value;
}

function toWire(field: ReflectedField, value: unknown): unknown {
  const type = field.resolvedType;
  if (typeof value === 'string') {
    if (type?.values !== undefined) return Object.hasOwn(type.values, value) ? type.values[value] : value;
    const unsigned = field.type === 'uint64' || field.type === 'fixed64';
    return LONG_TYPES.has(field.type) && INTEGER.test(value) && fits(value, unsigned) ? longOf(value, unsigned) : value;
  }
  if (type?.fieldsArray === undefined || typeof value !== 'object' || value === null) return value;
  return toWireValues(type, value as Record<string, unknown>);
}

export function toWireValues(type: ReflectedType, plain: Record<string, unknown>): Record<string, unknown> {
  const wire = { ...plain };
  for (const field of type.fieldsArray ?? []) {
    const value = wire[field.name];
    if (value === undefined || value === null) continue;
    field.resolve();
    if (field.repeated && Array.isArray(value)) wire[field.name] = value.map((item) => toWire(field, item));
    else if (field.map && typeof value === 'object') {
      wire[field.name] = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, toWire(field, item)]));
    } else wire[field.name] = toWire(field, value);
  }
  return wire;
}
