import { inspect } from 'node:util';
import { ROOT_CONTEXT, SpanKind, context, trace } from '@opentelemetry/api';
import type { Attributes, AttributeValue } from '@opentelemetry/api';
import { redactSensitive } from '../redaction/redact.js';
import type { RedactionOptions } from '../redaction/redact.js';
import { parameterNames, settle, wrapFunction, wrapMethod } from './method-wrapper.js';
import type { MethodAround } from './method-wrapper.js';
import { recordSpanError } from './span-errors.js';

export const TRACER_NAME = '@archinest/observability';
const MAX_ATTRIBUTE_LENGTH = 1024;
const UNREADABLE_VALUE = '<unreadable>';

export interface TraceSpanOptions {
  name?: string;
  kind?: SpanKind;
  attributes?: Attributes;
  captureArgs?: ReadonlyArray<string | number>;
  redact?: RedactionOptions;
}

export interface TraceClassOptions extends Omit<TraceSpanOptions, 'name'> {
  exclude?: readonly string[];
}

function toAttribute(value: unknown): AttributeValue {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  if (value === undefined || value === null) return inspect(value);
  let text: string;
  try {
    text = JSON.stringify(value) ?? inspect(value);
  } catch {
    text = inspect(value);
  }
  return text.length > MAX_ATTRIBUTE_LENGTH ? `${text.slice(0, MAX_ATTRIBUTE_LENGTH)}...` : text;
}

function capturedValue(label: string, value: unknown, redact: RedactionOptions | undefined): AttributeValue {
  try {
    return toAttribute(redactSensitive({ [label]: value }, redact)[label]);
  } catch {
    return UNREADABLE_VALUE;
  }
}

function captureArguments(
  original: (...args: never[]) => unknown,
  selectors: ReadonlyArray<string | number>,
  args: readonly unknown[],
  redact: RedactionOptions | undefined,
): Attributes {
  const names = parameterNames(original);
  const captured: Attributes = {};
  for (const selector of selectors) {
    const index = typeof selector === 'number' ? selector : names.indexOf(selector);
    if (index < 0 || index >= args.length) continue;
    const label = typeof selector === 'number' ? (names[index] || String(index)) : selector;
    captured[`code.function.arg.${label}`] = capturedValue(label, args[index], redact);
  }
  return captured;
}

interface SpanTarget extends TraceSpanOptions {
  root?: boolean;
}

function inSpan(functionName: string, original: (...args: never[]) => unknown, options: SpanTarget): MethodAround {
  const spanName = options.name ?? functionName;
  return (invoke, _self, args) => {
    const tracer = trace.getTracer(TRACER_NAME);
    const parent = options.root === true ? ROOT_CONTEXT : context.active();
    const previous = trace.getSpanContext(context.active());
    const attributes: Attributes = {
      'code.function.name': functionName,
      ...(options.attributes === undefined ? {} : redactSensitive(options.attributes, options.redact)),
      ...(options.captureArgs === undefined ? {} : captureArguments(original, options.captureArgs, args, options.redact)),
    };
    const span = tracer.startSpan(
      spanName,
      {
        kind: options.kind ?? SpanKind.INTERNAL,
        attributes,
        links: options.root === true && previous !== undefined ? [{ context: previous }] : [],
      },
      parent,
    );
    const scoped = trace.setSpan(parent, span);
    const finish = (): void => span.end();
    const fail = (error: unknown): void => {
      recordSpanError(span, error);
      span.end();
    };
    let result: unknown;
    try {
      result = context.with(scoped, invoke);
    } catch (error) {
      fail(error);
      throw error;
    }
    return settle(result, finish, fail);
  };
}

function spanDecorator(options: SpanTarget): MethodDecorator {
  return (target, propertyKey, descriptor) => {
    const owner = typeof target === 'function' ? target.name : target.constructor.name;
    const original = descriptor.value as unknown as (...args: never[]) => unknown;
    wrapMethod(descriptor, '@TraceSpan()', inSpan(`${owner}.${String(propertyKey)}`, original, options));
    return descriptor;
  };
}

export function traceSpan<F extends (...args: never[]) => unknown>(fn: F, options: TraceSpanOptions = {}): F {
  return wrapFunction(fn, 'traceSpan()', inSpan(fn.name || 'anonymous', fn, options));
}

export function TraceSpan(options: TraceSpanOptions = {}): MethodDecorator {
  return spanDecorator(options);
}

export function TraceRoot(options: TraceSpanOptions = {}): MethodDecorator {
  return spanDecorator({ ...options, root: true });
}

function isMethod(value: unknown): boolean {
  return typeof value === 'function' && !Function.prototype.toString.call(value).startsWith('class');
}

function traceMembers(target: object, options: TraceSpanOptions, excluded: ReadonlySet<string>): void {
  for (const name of Object.getOwnPropertyNames(target)) {
    if (name === 'constructor' || name.startsWith('_') || excluded.has(name)) continue;
    const descriptor = Object.getOwnPropertyDescriptor(target, name);
    if (descriptor === undefined || !isMethod(descriptor.value)) continue;
    spanDecorator(options)(target, name, descriptor);
    Object.defineProperty(target, name, descriptor);
  }
}

export function TraceClass({ exclude = [], ...options }: TraceClassOptions = {}): ClassDecorator {
  return (target) => {
    const excluded = new Set(exclude);
    traceMembers(target.prototype as object, options, excluded);
    traceMembers(target, options, excluded);
  };
}
