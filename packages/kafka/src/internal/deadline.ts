import { setTimeout as sleep } from 'node:timers/promises';
import { Logger } from '@nestjs/common';
import { ConnectionTimeoutError } from '@archinest/core';
import { describeFailure } from './failure-description.js';

const logger = new Logger('Kafka');

export async function withDeadline<T>(work: Promise<T>, milliseconds: number, previous?: unknown): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  let expiredFirst = false;
  const expired = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      expiredFirst = true;
      if (previous !== undefined) logger.warn(`Kafka deadline exceeded; last failure: ${describeFailure(previous)}`);
      reject(
        new ConnectionTimeoutError(
          { service: 'Kafka', timeoutSeconds: milliseconds / 1000 },
          previous === undefined ? {} : { cause: previous },
        ),
      );
    }, milliseconds);
  });
  work.catch((error: unknown) => {
    if (expiredFirst) logger.warn(`Kafka request failed after its deadline: ${describeFailure(error)}`);
  });
  try {
    return await Promise.race([work, expired]);
  } finally {
    clearTimeout(timer);
  }
}

export async function retryUntil<T>(attempt: () => Promise<T>, milliseconds: number, pause = 100): Promise<T> {
  const deadline = Date.now() + milliseconds;
  let failure: unknown;
  for (;;) {
    try {
      return await withDeadline(attempt(), Math.max(1, deadline - Date.now()), failure);
    } catch (error) {
      if (error instanceof ConnectionTimeoutError && failure !== undefined && error.cause === failure) throw error;
      failure = error;
    }
    if (Date.now() + pause >= deadline) {
      await sleep(Math.max(0, deadline - Date.now()));
      logger.warn(`Kafka request gave up: ${describeFailure(failure)}`);
      throw failure;
    }
    await sleep(pause);
  }
}
