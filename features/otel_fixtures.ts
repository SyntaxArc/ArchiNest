import 'reflect-metadata';
import { NotFoundError } from '@archinest/core';
import { CountCalls, MeasureDuration, Traced, TracedClass, TracedRoot } from '@archinest/observability';
import type { MeasureDurationOptions, MethodMetricOptions, TracedOptions } from '@archinest/observability';

export type Behaviour = 'returns' | 'throws-runtime' | 'throws-not-found';
export type Flavour = 'sync' | 'async';
export type DecoratorKind = 'traced' | 'traced-root' | 'measure-duration' | 'count-calls';

export interface WorkArguments {
  userId?: number;
  password?: string;
  payload?: unknown;
}

export class RuntimeFailure extends Error {
  constructor() {
    super('work failed');
    this.name = 'RuntimeFailure';
  }
}

export function failureFor(behaviour: Behaviour): Error | undefined {
  if (behaviour === 'throws-runtime') return new RuntimeFailure();
  if (behaviour === 'throws-not-found') return new NotFoundError();
  return undefined;
}

export type Work = (arguments_?: WorkArguments) => unknown;

export function decorate(
  kind: DecoratorKind,
  options: TracedOptions | MethodMetricOptions | MeasureDurationOptions,
  flavour: Flavour,
  behaviour: Behaviour,
  parameter: 'userId' | 'password' | 'payload' = 'userId',
): Work {
  class Holder {}
  const failure = failureFor(behaviour);
  const run = (_value?: unknown): string => {
    if (failure !== undefined) throw failure;
    return 'ok';
  };
  const implementations: Record<Flavour, Record<string, (value: never) => unknown>> = {
    sync: {
      userId: function work(userId: never) { return run(userId); },
      password: function work(password: never) { return run(password); },
      payload: function work(payload: never) { return run(payload); },
    },
    async: {
      userId: async function work(userId: never) { return run(userId); },
      password: async function work(password: never) { return run(password); },
      payload: async function work(payload: never) { return run(payload); },
    },
  };
  const renamed = (implementations[flavour] as Record<string, (value: never) => unknown>)[parameter] as (value: never) => unknown;
  Object.defineProperty(Holder.prototype, 'work', { value: renamed, writable: true, configurable: true });
  const descriptor = Object.getOwnPropertyDescriptor(Holder.prototype, 'work') as PropertyDescriptor;
  const decorator =
    kind === 'traced'
      ? Traced(options as TracedOptions)
      : kind === 'traced-root'
        ? TracedRoot(options as TracedOptions)
        : kind === 'measure-duration'
          ? MeasureDuration(options as MeasureDurationOptions)
          : CountCalls(options as MethodMetricOptions);
  const decorated = decorator(Holder.prototype, 'work', descriptor as TypedPropertyDescriptor<never>) ?? descriptor;
  Object.defineProperty(Holder.prototype, 'work', decorated);
  const instance = new Holder() as unknown as { work: (value: unknown) => unknown };
  return (arguments_ = {}) => instance.work(arguments_[parameter]);
}

@TracedClass()
export class TracedService {
  publicMethod(): string {
    return 'public';
  }

  _privateMethod(): string {
    return 'private';
  }

  static Nested = class Nested {};
}
