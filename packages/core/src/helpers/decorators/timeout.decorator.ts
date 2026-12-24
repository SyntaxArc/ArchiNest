import { DeadlineExceededError } from '../../models/errors/system.errors.js';
import { copyMetadata } from './metadata.js';
import type { AsyncMethodDecorator } from './retry.decorator.js';

type AsyncFunction = (this: unknown, ...args: unknown[]) => Promise<unknown>;

function limited(original: AsyncFunction, seconds: number, operation: string): AsyncFunction {
  const wrapped = async function (this: unknown, ...args: unknown[]): Promise<unknown> {
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new DeadlineExceededError({ timeout: seconds, operation }));
      }, seconds * 1000);
    });
    try {
      return await Promise.race([original.apply(this, args), deadline]);
    } finally {
      clearTimeout(timer);
    }
  };
  return copyMetadata(original, wrapped);
}

export function Timeout(seconds: number): AsyncMethodDecorator {
  return (_target, propertyKey, descriptor) => {
    const original = descriptor.value as unknown as AsyncFunction;
    descriptor.value = limited(original, seconds, String(propertyKey)) as unknown as NonNullable<typeof descriptor.value>;
    return descriptor;
  };
}

export function timeout<Args extends unknown[], Result>(
  original: (...args: Args) => Promise<Result>,
  seconds: number,
): (...args: Args) => Promise<Result> {
  return limited(original as AsyncFunction, seconds, original.name) as (...args: Args) => Promise<Result>;
}
