import { setTimeout as sleep } from 'node:timers/promises';
import { ConnectionTimeoutError } from '@archinest/core';

export async function withDeadline<T>(work: Promise<T>, milliseconds: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const expired = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new ConnectionTimeoutError({ service: 'Kafka', timeoutSeconds: milliseconds / 1000 })),
      milliseconds,
    );
  });
  try {
    return await Promise.race([work, expired]);
  } finally {
    clearTimeout(timer);
  }
}

export async function retryUntil<T>(attempt: () => Promise<T>, milliseconds: number, pause = 100): Promise<T> {
  const deadline = Date.now() + milliseconds;
  for (;;) {
    let failure: unknown;
    try {
      return await withDeadline(attempt(), Math.max(1, deadline - Date.now()));
    } catch (error) {
      failure = error;
    }
    if (Date.now() + pause >= deadline) {
      await sleep(Math.max(0, deadline - Date.now()));
      throw failure;
    }
    await sleep(pause);
  }
}
