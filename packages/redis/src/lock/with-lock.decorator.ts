import { Inject } from '@nestjs/common';
import { DistributedLock } from './distributed-lock.js';
import type { AcquireOptions } from './distributed-lock.js';

export const LOCK_SERVICE_PROPERTY = '__archinestDistributedLock';

export interface WithLockOptions<A extends any[] = any[]> extends AcquireOptions {
  key: string | ((...args: A) => string);
}

interface LockHolder {
  [LOCK_SERVICE_PROPERTY]?: DistributedLock;
}

export function WithLock<A extends any[] = any[]>(options: WithLockOptions<A>): MethodDecorator {
  return (target, propertyKey, descriptor) => {
    const original = descriptor.value as unknown;
    if (typeof original !== 'function') {
      throw new TypeError(`@WithLock() can only decorate methods, got ${String(propertyKey)}`);
    }
    Inject(DistributedLock)(target, LOCK_SERVICE_PROPERTY);
    const { key, ...acquire } = options;
    const wrapped = function (this: LockHolder, ...args: unknown[]): Promise<unknown> {
      const lock = this[LOCK_SERVICE_PROPERTY];
      if (lock === undefined) {
        throw new Error(`@WithLock() on ${String(propertyKey)} found no DistributedLock; import RedisModule`);
      }
      const name = typeof key === 'function' ? key(...(args as A)) : key;
      return lock.withLock(name, async () => (original as (...a: unknown[]) => unknown).apply(this, args), acquire);
    };
    Object.defineProperty(wrapped, 'name', { value: (original as { name: string }).name });
    for (const metadataKey of Reflect.getMetadataKeys(original)) {
      Reflect.defineMetadata(metadataKey, Reflect.getMetadata(metadataKey, original), wrapped);
    }
    descriptor.value = wrapped as typeof descriptor.value;
    return descriptor;
  };
}
