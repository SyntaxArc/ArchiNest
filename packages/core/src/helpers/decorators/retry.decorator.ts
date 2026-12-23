import { Logger } from '@nestjs/common';
import { ResourceExhaustedError } from '../../models/errors/resource.errors.js';
import { InvalidArgumentError } from '../../models/errors/validation.errors.js';
import { copyMetadata } from './metadata.js';

export type ErrorType = abstract new (...args: never[]) => Error;

export interface RetryOptions {
  maxRetries?: number;
  delay?: number;
  retryOn?: readonly ErrorType[];
  ignore?: readonly ErrorType[];
  resourceType?: string;
  backoff?: number;
  jitter?: number;
}

export type AsyncMethodDecorator = <T extends (...args: never[]) => Promise<unknown>>(
  target: object,
  propertyKey: string | symbol,
  descriptor: TypedPropertyDescriptor<T>,
) => TypedPropertyDescriptor<T>;

const logger = new Logger('retry');

function requireAtLeast(argumentName: string, value: number, minimum: number): void {
  if (!(value >= minimum)) throw new InvalidArgumentError({ argumentName, minimum });
}

function matches(error: unknown, types: readonly ErrorType[]): boolean {
  return types.some((type) => error instanceof type);
}

export function Retry(options: RetryOptions = {}): AsyncMethodDecorator {
  const { maxRetries = 3, delay = 1, backoff = 1, jitter = 0, retryOn, ignore, resourceType } = options;
  requireAtLeast('maxRetries', maxRetries, 1);
  requireAtLeast('delay', delay, 0);
  requireAtLeast('backoff', backoff, 1);
  requireAtLeast('jitter', jitter, 0);

  const shouldRetry = (error: unknown): boolean => {
    if (ignore !== undefined && matches(error, ignore)) return false;
    return retryOn === undefined || retryOn.length === 0 || matches(error, retryOn);
  };
  const nextDelayMs = (attempt: number): number => {
    const base = delay * backoff ** (attempt - 1);
    return (base + Math.random() * base * jitter) * 1000;
  };

  return (_target, _propertyKey, descriptor) => {
    const original = descriptor.value as unknown as (this: unknown, ...args: unknown[]) => Promise<unknown>;
    const wrapped = async function (this: unknown, ...args: unknown[]): Promise<unknown> {
      let lastError: unknown;
      for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
        try {
          const result = await original.apply(this, args);
          if (attempt > 1) logger.log(`Attempt ${attempt} succeeded.`);
          return result;
        } catch (error) {
          if (!shouldRetry(error)) throw error;
          lastError = error;
          logger.warn(`Attempt ${attempt} failed: ${error instanceof Error ? error.message : String(error)}`);
          if (attempt < maxRetries) await new Promise((resolve) => setTimeout(resolve, nextDelayMs(attempt)));
        }
      }
      throw new ResourceExhaustedError(resourceType === undefined ? undefined : { resourceType }, { cause: lastError });
    };
    descriptor.value = copyMetadata(original, wrapped) as unknown as NonNullable<typeof descriptor.value>;
    return descriptor;
  };
}
