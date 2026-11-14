import type { LogLevel } from '@nestjs/common';

import { inspect } from 'node:util';

export type NestLogLevel = LogLevel;

export interface ParsedLogCall {
  message: string;
  context: string | undefined;
  attributes: Record<string, unknown>;
  error: unknown;
}

const STACK_MARKER = '\n    at ';

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Error);
}

function takeContext(level: NestLogLevel, args: unknown[]): { context: string | undefined; stack: string | undefined } {
  const last = args[args.length - 1];
  if (args.length < 2 || typeof last !== 'string') return { context: undefined, stack: undefined };
  args.pop();
  if (level !== 'error' && level !== 'fatal') return { context: last, stack: undefined };
  const previous = args[args.length - 1];
  if (args.length >= 2 && typeof previous === 'string') {
    args.pop();
    return { context: last, stack: previous };
  }
  return last.includes(STACK_MARKER) ? { context: undefined, stack: last } : { context: last, stack: undefined };
}

export function parseLogCall(level: NestLogLevel, message: unknown, params: readonly unknown[]): ParsedLogCall {
  const args: unknown[] = [message, ...params];
  const { context, stack } = takeContext(level, args);
  const attributes: Record<string, unknown> = {};
  let error: unknown;
  let text = '';
  const [first, ...rest] = args;
  if (typeof first === 'string') text = first;
  else if (first instanceof Error) {
    text = first.message;
    error = first;
  } else if (isPlainRecord(first)) {
    const { message: inner, msg, ...remaining } = first;
    const candidate = inner ?? msg;
    text = typeof candidate === 'string' ? candidate : '';
    Object.assign(attributes, remaining);
  } else if (first !== undefined) {
    text = inspect(first);
  }
  const extras: string[] = [];
  for (const item of rest) {
    if (item instanceof Error) error ??= item;
    else if (isPlainRecord(item)) Object.assign(attributes, item);
    else if (item !== undefined) extras.push(inspect(item));
  }
  if (extras.length > 0) text = [text, ...extras].filter((part) => part !== '').join(' ');
  if (stack !== undefined && error === undefined) attributes['stack'] = stack;
  return { message: text, context, attributes, error };
}
