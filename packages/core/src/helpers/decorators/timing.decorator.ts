import { Logger } from '@nestjs/common';
import { copyMetadata } from './metadata.js';

export const TIMING_LOG_CONTEXT = 'timing';

const logger = new Logger(TIMING_LOG_CONTEXT);

export function Timing(): MethodDecorator {
  return (_target, propertyKey, descriptor) => {
    const original = descriptor.value as unknown as (this: unknown, ...args: unknown[]) => unknown;
    const wrapped = function (this: unknown, ...args: unknown[]): unknown {
      if (!Logger.isLevelEnabled('debug')) return original.apply(this, args);
      const start = performance.now();
      const report = (): void => {
        const seconds = ((performance.now() - start) / 1000).toFixed(4);
        logger.debug(`${String(propertyKey)} took ${seconds} seconds to execute.`);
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
    descriptor.value = copyMetadata(original, wrapped) as unknown as NonNullable<typeof descriptor.value>;
    return descriptor;
  };
}
