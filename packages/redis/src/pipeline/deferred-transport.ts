import { replyError } from '../mocks/mock-store.js';
import type { RedisPipeline } from '../ports/pipeline.types.js';
import { queuedPipeline } from './queued-pipeline.js';

interface Operation {
  run(): Promise<void>;
  abort(error: unknown): void;
}

export function deferredPipeline(commands: object, guard: () => void = () => undefined): RedisPipeline {
  const operations: Operation[] = [];
  const submit = (invoke: () => Promise<unknown>): Promise<unknown> =>
    new Promise((resolve, reject) => {
      operations.push({ run: () => invoke().then(resolve, reject), abort: reject });
    });
  return queuedPipeline({
    commands,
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
