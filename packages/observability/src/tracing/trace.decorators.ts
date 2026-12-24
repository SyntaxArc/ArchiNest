import { inspect } from 'node:util';
import { ROOT_CONTEXT, SpanKind, context, trace } from '@opentelemetry/api';
import type { Attributes, AttributeValue } from '@opentelemetry/api';
import { redactSensitive } from '../redaction/redact.js';
import type { RedactionOptions } from '../redaction/redact.js';
import { parameterNames, settle, wrapMethod } from './method-wrapper.js';
import { recordSpanError } from './span-errors.js';

export const TRACER_NAME = '@archinest/observability';
const MAX_ATTRIBUTE_LENGTH = 1024;

export interface TraceSpanOptions {
  name?: string;
  kind?: SpanKind;
  attributes?: Attributes;
  captureArgs?: ReadonlyArray<string | number>;
  root?: boolean;
  redact?: RedactionOptions;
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
    const safe = redactSensitive({ [label]: args[index] }, redact);
    captured[`code.function.arg.${label}`] = toAttribute(safe[label]);
  }
  return captured;
}

export function TraceSpan(options: TraceSpanOptions = {}): MethodDecorator {
  return (target, propertyKey, descriptor) => {
    const owner = typeof target === 'function' ? target.name : target.constructor.name;
    const functionName = `${owner}.${String(propertyKey)}`;
    const spanName = options.name ?? functionName;
    const original = descriptor.value as unknown as (...args: never[]) => unknown;
    wrapMethod(descriptor, '@TraceSpan()', (invoke, _self, args) => {
      const tracer = trace.getTracer(TRACER_NAME);
      const parent = options.root === true ? ROOT_CONTEXT : context.active();
      const previous = trace.getSpanContext(context.active());
      const attributes: Attributes = {
        'code.function.name': functionName,
        ...(options.attributes === undefined ? {} : redactSensitive(options.attributes, options.redact)),
        ...(options.captureArgs === undefined
          ? {}
          : captureArguments(original, options.captureArgs, args, options.redact)),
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
    });
    return descriptor;
  };
}

export function TraceRoot(options: Omit<TraceSpanOptions, 'root'> = {}): MethodDecorator {
  return TraceSpan({ ...options, root: true });
}

export function TraceClass(options: Omit<TraceSpanOptions, 'name' | 'root'> = {}): ClassDecorator {
  return (target) => {
    const prototype = target.prototype as Record<string, unknown>;
    for (const name of Object.getOwnPropertyNames(prototype)) {
      if (name === 'constructor' || name.startsWith('_')) continue;
      const descriptor = Object.getOwnPropertyDescriptor(prototype, name);
      if (descriptor === undefined || typeof descriptor.value !== 'function') continue;
      TraceSpan(options)(prototype, name, descriptor);
      Object.defineProperty(prototype, name, descriptor);
    }
  };
}
