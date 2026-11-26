import type { IncrExOptions, IncrExResult } from '../resources/strings/strings.types.js';

export function incrExArguments(options: IncrExOptions): string[] {
  const by = options.byFloat ?? options.byInt ?? 1;
  let expiryKind = '';
  let expiryValue = '';
  if (options.persist === true) {
    expiryKind = 'PERSIST';
  } else if (options.ex !== undefined) {
    [expiryKind, expiryValue] = ['EX', String(options.ex)];
  } else if (options.px !== undefined) {
    [expiryKind, expiryValue] = ['PX', String(options.px)];
  } else if (options.exat !== undefined) {
    [expiryKind, expiryValue] = ['EXAT', String(options.exat)];
  } else if (options.pxat !== undefined) {
    [expiryKind, expiryValue] = ['PXAT', String(options.pxat)];
  }
  return [
    String(by),
    options.lBound === undefined ? '' : String(options.lBound),
    options.uBound === undefined ? '' : String(options.uBound),
    options.saturate === true ? '1' : '0',
    expiryKind,
    expiryValue,
    options.enx === true ? '1' : '0',
  ];
}

export function parseIncrExResult(reply: unknown): IncrExResult {
  const [value, applied] = reply as [string, string];
  return [Number(value), Number(applied)];
}

export function validateIncrEx(options: IncrExOptions): void {
  if (options.byFloat !== undefined && options.byInt !== undefined) {
    throw new TypeError('increx accepts byInt or byFloat, not both');
  }
  const expiries = [options.ex, options.px, options.exat, options.pxat].filter((value) => value !== undefined);
  if (expiries.length + (options.persist === true ? 1 : 0) > 1) {
    throw new TypeError('increx accepts a single expiry option');
  }
}
