import { Inject } from '@nestjs/common';
import { InternalError } from '../models/errors/index.js';
import { getTransactionRunnerToken, isDefaultDatabase, runnerModuleHint } from './transaction-runner.js';
import type { TransactionOptions, TransactionRunner } from './transaction-runner.js';

export const TRANSACTION_RUNNER_PROPERTY = '__archinestTransactionRunner';

type RunnerHolder = Record<string, TransactionRunner | undefined>;

export function Transactional(database?: string | TransactionOptions, settings?: TransactionOptions): MethodDecorator {
  const name = typeof database === 'string' ? database : undefined;
  const options = typeof database === 'string' ? settings : database;
  const property = isDefaultDatabase(name) ? TRANSACTION_RUNNER_PROPERTY : `${TRANSACTION_RUNNER_PROPERTY}:${name}`;
  return (target, propertyKey, descriptor) => {
    const original = descriptor.value;
    if (typeof original !== 'function') {
      throw new TypeError(`@Transactional() can only decorate methods, got ${String(propertyKey)}`);
    }
    Inject(getTransactionRunnerToken(name))(target, property);
    const wrapped = function (this: RunnerHolder, ...args: unknown[]): Promise<unknown> {
      const runner = this[property];
      if (runner === undefined) {
        const database = name === undefined ? '' : ` for database "${name}"`;
        throw new InternalError(
          { method: String(propertyKey), ...(name === undefined ? {} : { database: name }) },
          {
            message: `@Transactional() on ${String(propertyKey)} found no TransactionRunner${database}; import ${runnerModuleHint(name)}`,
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
