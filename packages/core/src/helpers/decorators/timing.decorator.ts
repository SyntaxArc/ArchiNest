import { Logger } from '@nestjs/common';
import { copyMetadata } from './metadata.js';

export const TIMING_LOG_CONTEXT = 'timing';

const logger = new Logger(TIMING_LOG_CONTEXT);

type AnyFunction = (this: unknown, ...args: unknown[]) => unknown;

function timed(original: AnyFunction, name: string): AnyFunction {
  const wrapped = function (this: unknown, ...args: unknown[]): unknown {
    if (!Logger.isLevelEnabled('debug')) return original.apply(this, args);
    const start = performance.now();
    const report = (): void => {
      const seconds = ((performance.now() - start) / 1000).toFixed(4);
      logger.debug(`${name} took ${seconds} seconds to execute.`);
    };
    let pending = false;
    try {
      const result = original.apply(this, args);
      if (result instanceof Promise) {
        pending = true;
        return result.finally(report);
      }
      return result;
    } finally {
      if (!pending) report();
    }
  };
  return copyMetadata(original, wrapped);
}

export function Timing(): MethodDecorator {
  return (_target, propertyKey, descriptor) => {
    const original = descriptor.value as unknown as AnyFunction;
    descriptor.value = timed(original, String(propertyKey)) as unknown as NonNullable<typeof descriptor.value>;
    return descriptor;
  };
}

export function timing<Args extends unknown[], Result>(original: (...args: Args) => Result): (...args: Args) => Result {
  return timed(original as AnyFunction, original.name) as (...args: Args) => Result;
}
