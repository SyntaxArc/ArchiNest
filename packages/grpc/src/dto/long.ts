export interface LongBits {
  low: number;
  high: number;
  unsigned: boolean;
}

const INTEGER = /^-?\d+$/;

export function fitsLong(text: string, unsigned: boolean): boolean {
  if (!INTEGER.test(text)) return false;
  const value = BigInt(text);
  return (unsigned ? BigInt.asUintN(64, value) : BigInt.asIntN(64, value)) === value;
}

export function longOf(value: bigint, unsigned: boolean): LongBits {
  return { low: Number(BigInt.asIntN(32, value)), high: Number(BigInt.asIntN(32, value >> 32n)), unsigned };
}

export function bigIntOf(value: unknown): bigint {
  if (typeof value !== 'object' || value === null) return BigInt((value ?? 0) as string | number);
  const { low, high, unsigned } = value as LongBits;
  const bits = (BigInt(high >>> 0) << 32n) | BigInt(low >>> 0);
  return unsigned ? bits : BigInt.asIntN(64, bits);
}
