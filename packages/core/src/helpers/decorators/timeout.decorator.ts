import { DeadlineExceededError } from '../../models/errors/system.errors.js';
import { copyMetadata } from './metadata.js';
import type { AsyncMethodDecorator } from './retry.decorator.js';

export function Timeout(seconds: number): AsyncMethodDecorator {
  return (_target, propertyKey, descriptor) => {
    const original = descriptor.value as unknown as (this: unknown, ...args: unknown[]) => Promise<unknown>;
    const wrapped = async function (this: unknown, ...args: unknown[]): Promise<unknown> {
      let timer: NodeJS.Timeout | undefined;
      const deadline = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new DeadlineExceededError({ timeout: seconds, operation: String(propertyKey) }));
        }, seconds * 1000);
      });
      try {
        return await Promise.race([original.apply(this, args), deadline]);
      } finally {
        clearTimeout(timer);
      }
    };
    descriptor.value = copyMetadata(original, wrapped) as unknown as NonNullable<typeof descriptor.value>;
    return descriptor;
  };
}
