import { Inject } from '@nestjs/common';
import { AtomicRunner } from './atomic-runner.js';
import type { AtomicOptions } from './atomic-runner.js';

export const ATOMIC_RUNNER_PROPERTY = '__archinestAtomicRunner';

interface RunnerHolder {
  [ATOMIC_RUNNER_PROPERTY]?: AtomicRunner;
}

export function Atomic(options?: AtomicOptions): MethodDecorator {
  return (target, propertyKey, descriptor) => {
    const original = descriptor.value;
    if (typeof original !== 'function') {
      throw new TypeError(`@Atomic() can only decorate methods, got ${String(propertyKey)}`);
    }
    Inject(AtomicRunner)(target, ATOMIC_RUNNER_PROPERTY);
    const wrapped = function (this: RunnerHolder, ...args: unknown[]): Promise<unknown> {
      const runner = this[ATOMIC_RUNNER_PROPERTY];
      if (runner === undefined) {
        throw new Error(
          `@Atomic() on ${String(propertyKey)} found no AtomicRunner; provide one, for example by importing PostgresModule`,
        );
      }
      return runner.run(() => Promise.resolve(original.apply(this, args)), options);
    };
    Object.defineProperty(wrapped, 'name', { value: original.name });
    for (const key of Reflect.getMetadataKeys(original)) {
      Reflect.defineMetadata(key, Reflect.getMetadata(key, original), wrapped);
    }
    descriptor.value = wrapped as typeof descriptor.value;
    return descriptor;
  };
}
