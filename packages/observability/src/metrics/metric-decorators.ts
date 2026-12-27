import { Logger } from '@nestjs/common';
import type { Attributes } from '@opentelemetry/api';
import { metricOutcome } from '../tracing/span-errors.js';
import { OtelConfigSection } from '@archinest/core';
import { getObservability } from '../sdk/start.js';
import { settle, wrapFunction, wrapMethod } from '../tracing/method-wrapper.js';
import type { MethodAround } from '../tracing/method-wrapper.js';
import { currentInstrument } from './metrics.js';

export interface MethodMetricOptions {
  name?: string;
  description?: string;
  attributes?: Attributes;
}

export interface MeasureDurationOptions extends MethodMetricOptions {
  buckets?: readonly number[];
  unit?: 's' | 'ms';
}

const logger = new Logger('Observability');

const PER_SECOND = { s: 1, ms: 1000 } as const;

function safely(record: (extra: Attributes) => void): (extra: Attributes) => void {
  return (extra) => {
    try {
      record(extra);
    } catch (error) {
      logger.warn(`Failed to record metric: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
}

function ownerName(target: object): string {
  return typeof target === 'function' ? target.name : target.constructor.name;
}

function configuredBuckets(): readonly number[] {
  return getObservability()?.config.METRICS_DURATION_BUCKETS_S ?? new OtelConfigSection().METRICS_DURATION_BUCKETS_S;
}

function recorded(invoke: () => unknown, emit: (extra: Attributes) => void): unknown {
  const record = safely(emit);
  let result: unknown;
  try {
    result = invoke();
  } catch (error) {
    record(metricOutcome(error));
    throw error;
  }
  return settle(result, () => record({ status: 'ok' }), (error) => record(metricOutcome(error)));
}

function timing(label: string, options: MeasureDurationOptions): MethodAround {
  const unit = options.unit ?? 's';
  const scale = PER_SECOND[unit];
  const histogram = currentInstrument((meter) =>
    meter.createHistogram(options.name ?? `${label}.duration`.toLowerCase(), {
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
  const counter = currentInstrument((meter) =>
    meter.createCounter(options.name ?? `${label}.calls`.toLowerCase(), {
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
