import { InternalError } from '@archinest/core';
import { childOf } from './xml.js';
import type { XmlElement } from './xml.js';

export function textField(result: XmlElement, name: string): string | undefined {
  const text = childOf(result, name)?.text ?? '';
  return text === '' ? undefined : text;
}

export function numberField(result: XmlElement, name: string): number | undefined {
  const text = textField(result, name)?.trim();
  if (text === undefined || text === '') return undefined;
  if (!/^-?\d+$/.test(text) || !Number.isSafeInteger(Number(text))) throw new InternalError();
  return Number(text);
}

export function statusOf(result: XmlElement): number {
  const status = numberField(result, 'Status');
  if (status === undefined) throw new InternalError();
  return status;
}
