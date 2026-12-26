import { wire } from '../internal/arguments.js';
import { toCacheError } from '../internal/error-mapping.js';
import type { RedisPipeline } from '../ports/pipeline.types.js';
import type { RedisValue } from '../ports/redis.types.js';

type Invocation = () => Promise<unknown>;
type Command = (...args: unknown[]) => Promise<unknown>;

export interface PipelineTransport {
  readonly commands: object;
  submit(invoke: Invocation): Promise<unknown>;
  call(command: string, args: (string | Buffer)[]): Promise<unknown>;
  flush(): Promise<void>;
}

export function queuedPipeline(transport: PipelineTransport): RedisPipeline {
  const results: Promise<unknown>[] = [];

  const queue = (result: Promise<unknown>): RedisPipeline => {
    results.push(result);
    result.catch(() => undefined);
    return pipeline;
  };

  const call = (command: string, ...args: RedisValue[]): RedisPipeline =>
    queue(transport.call(command, args.map(wire)));

  const exec = async (): Promise<unknown[]> => {
    const queued = results.splice(0);
    const [flushed] = await Promise.allSettled([transport.flush()]);
    const settled = await Promise.allSettled(queued);
    const failed = [flushed, ...settled].find((outcome) => outcome.status === 'rejected');
    if (failed !== undefined) throw toCacheError(failed.reason);
    return settled.map((outcome) => (outcome as PromiseFulfilledResult<unknown>).value);
  };

  const pipeline: RedisPipeline = new Proxy(transport.commands, {
    get: (commands, name): unknown => {
      if (name === 'call') return call;
      if (name === 'exec') return exec;
      const command: unknown = Reflect.get(commands, name);
      if (typeof command !== 'function' || name in Object.prototype) return command;
      return (...args: unknown[]) => queue(transport.submit(() => (command as Command).apply(commands, args)));
    },
  }) as RedisPipeline;

  return pipeline;
}
