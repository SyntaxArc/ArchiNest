import { metrics } from '@opentelemetry/api';
import type { Attributes, Counter, Histogram, MeterProvider } from '@opentelemetry/api';
import { isHandledClientError, errorType } from '../tracing/span-errors.js';
import { OtelConfigSection } from '@archinest/core';
import { getObservability } from '../sdk/start.js';
import { settle, wrapFunction, wrapMethod } from '../tracing/method-wrapper.js';
import type { MethodAround } from '../tracing/method-wrapper.js';
import { METER_NAME } from './metrics.js';

export interface MethodMetricOptions {
  name?: string;
  description?: string;
  attributes?: Attributes;
}

export interface MeasureDurationOptions extends MethodMetricOptions {
  buckets?: readonly number[];
  unit?: 's' | 'ms';
}

function lazy<T>(create: () => T): () => T {
  let provider: MeterProvider | undefined;
  let instrument: T | undefined;
  return () => {
    const active = metrics.getMeterProvider();
    if (instrument === undefined || provider !== active) {
      provider = active;
      instrument = create();
    }
    return instrument;
  };
}

const PER_SECOND = { s: 1, ms: 1000 } as const;

function outcome(error: unknown): Attributes {
  if (error instanceof Error && error.name === 'AbortError') return { status: 'cancelled', 'error.type': error.name };
  if (isHandledClientError(error)) return { status: 'ok' };
  return { status: 'error', 'error.type': errorType(error) };
}

function ownerName(target: object): string {
  return typeof target === 'function' ? target.name : target.constructor.name;
}

function configuredBuckets(): readonly number[] {
  return getObservability()?.config.METRICS_DURATION_BUCKETS_S ?? new OtelConfigSection().METRICS_DURATION_BUCKETS_S;
}

function recorded(invoke: () => unknown, record: (extra: Attributes) => void): unknown {
  let result: unknown;
  try {
    result = invoke();
  } catch (error) {
    record(outcome(error));
    throw error;
  }
  return settle(result, () => record({ status: 'ok' }), (error) => record(outcome(error)));
}

function timing(label: string, options: MeasureDurationOptions): MethodAround {
  const unit = options.unit ?? 's';
  const scale = PER_SECOND[unit];
  const histogram = lazy<Histogram>(() =>
    metrics.getMeter(METER_NAME).createHistogram(options.name ?? `${label}.duration`.toLowerCase(), {
      unit,
      description: options.description ?? `Duration of ${label}`,
      advice: { explicitBucketBoundaries: [...(options.buckets ?? configuredBuckets().map((bucket) => bucket * scale))] },
    }),
  );
  return (invoke) => {
    const started = performance.now();
    return recorded(invoke, (extra) =>
      histogram().record(((performance.now() - started) / 1000) * scale, { ...options.attributes, ...extra }),
    );
  };
}

function counting(label: string, options: MethodMetricOptions): MethodAround {
  const counter = lazy<Counter>(() =>
    metrics.getMeter(METER_NAME).createCounter(options.name ?? `${label}.calls`.toLowerCase(), {
      description: options.description ?? `Calls of ${label}`,
    }),
  );
  return (invoke) => recorded(invoke, (extra) => counter().add(1, { ...options.attributes, ...extra }));
}

export function measureDuration<F extends (...args: never[]) => unknown>(fn: F, options: MeasureDurationOptions = {}): F {
  return wrapFunction(fn, 'measureDuration()', timing(fn.name || 'anonymous', options));
}

export function countCalls<F extends (...args: never[]) => unknown>(fn: F, options: MethodMetricOptions = {}): F {
  return wrapFunction(fn, 'countCalls()', counting(fn.name || 'anonymous', options));
}

export function MeasureDuration(options: MeasureDurationOptions = {}): MethodDecorator {
  return (target, propertyKey, descriptor) => {
    wrapMethod(descriptor, '@MeasureDuration()', timing(`${ownerName(target)}.${String(propertyKey)}`, options));
    return descriptor;
  };
}

export function CountCalls(options: MethodMetricOptions = {}): MethodDecorator {
  return (target, propertyKey, descriptor) => {
    wrapMethod(descriptor, '@CountCalls()', counting(`${ownerName(target)}.${String(propertyKey)}`, options));
    return descriptor;
  };
}
