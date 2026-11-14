import { metrics } from '@opentelemetry/api';
import type { Attributes, Counter, Histogram, MeterProvider } from '@opentelemetry/api';
import { isHandledClientError, errorType } from '../tracing/span-errors.js';
import { settle, wrapMethod } from '../tracing/method-wrapper.js';
import { METER_NAME } from './metrics.js';

export const DEFAULT_DURATION_BUCKETS_S: readonly number[] = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

export interface MethodMetricOptions {
  name?: string;
  description?: string;
  attributes?: Attributes;
}

export interface MeasureDurationOptions extends MethodMetricOptions {
  buckets?: readonly number[];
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

function outcome(error: unknown): Attributes {
  if (isHandledClientError(error)) return { status: 'ok' };
  return { status: 'error', 'error.type': errorType(error) };
}

function ownerName(target: object): string {
  return typeof target === 'function' ? target.name : target.constructor.name;
}

export function MeasureDuration(options: MeasureDurationOptions = {}): MethodDecorator {
  return (target, propertyKey, descriptor) => {
    const name = options.name ?? `${ownerName(target)}.${String(propertyKey)}.duration`.toLowerCase();
    const histogram = lazy<Histogram>(() =>
      metrics.getMeter(METER_NAME).createHistogram(name, {
        unit: 's',
        description: options.description ?? `Duration of ${ownerName(target)}.${String(propertyKey)}`,
        advice: { explicitBucketBoundaries: [...(options.buckets ?? DEFAULT_DURATION_BUCKETS_S)] },
      }),
    );
    wrapMethod(descriptor, '@MeasureDuration()', (invoke) => {
      const started = performance.now();
      const record = (extra: Attributes): void =>
        histogram().record((performance.now() - started) / 1000, { ...options.attributes, ...extra });
      let result: unknown;
      try {
        result = invoke();
      } catch (error) {
        record(outcome(error));
        throw error;
      }
      return settle(result, () => record({ status: 'ok' }), (error) => record(outcome(error)));
    });
    return descriptor;
  };
}

export function CountCalls(options: MethodMetricOptions = {}): MethodDecorator {
  return (target, propertyKey, descriptor) => {
    const name = options.name ?? `${ownerName(target)}.${String(propertyKey)}.calls`.toLowerCase();
    const counter = lazy<Counter>(() =>
      metrics.getMeter(METER_NAME).createCounter(name, {
        description: options.description ?? `Calls of ${ownerName(target)}.${String(propertyKey)}`,
      }),
    );
    wrapMethod(descriptor, '@CountCalls()', (invoke) => {
      const record = (extra: Attributes): void => counter().add(1, { ...options.attributes, ...extra });
      let result: unknown;
      try {
        result = invoke();
      } catch (error) {
        record(outcome(error));
        throw error;
      }
      return settle(result, () => record({ status: 'ok' }), (error) => record(outcome(error)));
    });
    return descriptor;
  };
}
