import { Inject, Injectable } from '@nestjs/common';
import { ValueType, metrics } from '@opentelemetry/api';
import type { Attributes, Counter, Gauge, Histogram, Meter, MeterProvider, ObservableGauge, UpDownCounter } from '@opentelemetry/api';
import { OBSERVABILITY_OPTIONS } from '../nest/observability.tokens.js';
import type { ResolvedObservabilityOptions } from '../nest/observability.options.js';
import { metricOutcome } from '../tracing/span-errors.js';

export const METER_NAME = '@archinest/observability';

export interface InstrumentOptions {
  description?: string;
  unit?: string;
  valueType?: ValueType;
}

export interface HistogramOptions extends InstrumentOptions {
  buckets?: readonly number[];
}

export function currentInstrument<T>(create: (meter: Meter) => T): () => T {
  let provider: MeterProvider | undefined;
  let instrument: T | undefined;
  return () => {
    const active = metrics.getMeterProvider();
    if (instrument === undefined || provider !== active) {
      provider = active;
      instrument = create(active.getMeter(METER_NAME));
    }
    return instrument;
  };
}

export class CounterMetric {
  constructor(private readonly counter: () => Counter) {}

  add(value = 1, attributes?: Attributes): void {
    this.counter().add(value, attributes);
  }
}

export class UpDownCounterMetric {
  constructor(private readonly counter: () => UpDownCounter) {}

  add(value: number, attributes?: Attributes): void {
    this.counter().add(value, attributes);
  }

  increment(attributes?: Attributes): void {
    this.counter().add(1, attributes);
  }

  decrement(attributes?: Attributes): void {
    this.counter().add(-1, attributes);
  }
}

export class GaugeMetric {
  constructor(private readonly gauge: () => Gauge) {}

  set(value: number, attributes?: Attributes): void {
    this.gauge().record(value, attributes);
  }
}

export class HistogramMetric {
  constructor(private readonly histogram: () => Histogram) {}

  record(value: number, attributes?: Attributes): void {
    this.histogram().record(value, attributes);
  }

  startTimer(attributes?: Attributes): (extra?: Attributes) => number {
    const started = performance.now();
    return (extra) => {
      const seconds = (performance.now() - started) / 1000;
      this.histogram().record(seconds, { ...attributes, ...extra });
      return seconds;
    };
  }

  async measure<T>(work: () => Promise<T> | T, attributes?: Attributes): Promise<T> {
    const stop = this.startTimer(attributes);
    try {
      const result = await work();
      stop({ status: 'ok' });
      return result;
    } catch (error) {
      stop(metricOutcome(error));
      throw error;
    }
  }
}

@Injectable()
export class Metrics {
  private readonly defaultBuckets: readonly number[] | undefined;
  private readonly cache = new Map<string, unknown>();

  constructor(@Inject(OBSERVABILITY_OPTIONS) options: ResolvedObservabilityOptions) {
    const configured = options.config.METRICS_DURATION_BUCKETS_S.map(Number);
    this.defaultBuckets = configured.length > 0 ? configured : undefined;
  }

  counter(name: string, options: InstrumentOptions = {}): CounterMetric {
    return this.cached(`counter:${name}`, () => new CounterMetric(currentInstrument((meter) => meter.createCounter(name, options))));
  }

  upDownCounter(name: string, options: InstrumentOptions = {}): UpDownCounterMetric {
    return this.cached(
      `updown:${name}`,
      () => new UpDownCounterMetric(currentInstrument((meter) => meter.createUpDownCounter(name, options))),
    );
  }

  gauge(name: string, options: InstrumentOptions = {}): GaugeMetric {
    return this.cached(`gauge:${name}`, () => new GaugeMetric(currentInstrument((meter) => meter.createGauge(name, options))));
  }

  histogram(name: string, options: HistogramOptions = {}): HistogramMetric {
    return this.cached(`histogram:${name}`, () => {
      const { buckets, ...rest } = options;
      const boundaries = buckets ?? (rest.unit === 's' ? this.defaultBuckets : undefined);
      const settings = { ...rest, ...(boundaries === undefined ? {} : { advice: { explicitBucketBoundaries: [...boundaries] } }) };
      return new HistogramMetric(currentInstrument((meter) => meter.createHistogram(name, settings)));
    });
  }

  observableGauge(
    name: string,
    observe: () => number | Array<{ value: number; attributes?: Attributes }>,
    options: InstrumentOptions = {},
  ): ObservableGauge {
    return this.cached(`observable:${name}`, () => {
      const gauge = metrics.getMeter(METER_NAME).createObservableGauge(name, options);
      gauge.addCallback((result) => {
        const observed = observe();
        if (typeof observed === 'number') result.observe(observed);
        else for (const item of observed) result.observe(item.value, item.attributes);
      });
      return gauge;
    });
  }

  private cached<T>(key: string, create: () => T): T {
    const existing = this.cache.get(key);
    if (existing !== undefined) return existing as T;
    const created = create();
    this.cache.set(key, created);
    return created;
  }
}
