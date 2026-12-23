import { Inject } from '@nestjs/common';
import { InternalError } from '../models/errors/index.js';
import { getAtomicRunnerToken, isDefaultDatabase } from './atomic-runner.js';
import type { AtomicOptions, AtomicRunner } from './atomic-runner.js';

export const ATOMIC_RUNNER_PROPERTY = '__archinestAtomicRunner';

type RunnerHolder = Record<string, AtomicRunner | undefined>;

export function Atomic(database?: string | AtomicOptions, settings?: AtomicOptions): MethodDecorator {
  const name = typeof database === 'string' ? database : undefined;
  const options = typeof database === 'string' ? settings : database;
  const property = isDefaultDatabase(name) ? ATOMIC_RUNNER_PROPERTY : `${ATOMIC_RUNNER_PROPERTY}:${name}`;
  return (target, propertyKey, descriptor) => {
    const original = descriptor.value;
    if (typeof original !== 'function') {
      throw new TypeError(`@Atomic() can only decorate methods, got ${String(propertyKey)}`);
    }
    Inject(getAtomicRunnerToken(name))(target, property);
    const wrapped = function (this: RunnerHolder, ...args: unknown[]): Promise<unknown> {
      const runner = this[property];
      if (runner === undefined) {
        throw new InternalError(
            { method: String(propertyKey), ...(name === undefined ? {} : { database: name }) },
            {
              message: `@Atomic() on ${String(propertyKey)} found no AtomicRunner${name === undefined ? '' : ` for database "${name}"`}; provide one, for example by importing PostgresModule`,
          },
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
