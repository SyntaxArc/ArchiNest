import { replyError } from '../mocks/mock-store.js';
import type { RedisCommandResources } from '../ports/pipeline.types.js';
import { QueuedPipeline } from './queued-pipeline.js';

interface Operation {
  run(): Promise<void>;
  abort(error: unknown): void;
}

export function deferredPipeline(resources: RedisCommandResources, guard: () => void = () => undefined): QueuedPipeline {
  const operations: Operation[] = [];
  const submit = (invoke: () => Promise<unknown>): Promise<unknown> =>
    new Promise((resolve, reject) => {
      operations.push({ run: () => invoke().then(resolve, reject), abort: reject });
    });
  return new QueuedPipeline({
    resources,
    submit,
    call: (command) =>
      submit(async () => {
        throw replyError(command.toUpperCase(), 'call() is not supported by the mock');
      }),
    flush: async () => {
      const queued = operations.splice(0);
      try {
        guard();
      } catch (error) {
        for (const operation of queued) operation.abort(error);
        throw error;
      }
      for (const operation of queued) await operation.run();
    },
  });
}
