import type { Logger } from '@nestjs/common';
import type { ChainableCommander, Redis } from 'ioredis';
import { PinnedConnection } from '../internal/connection.js';
import { guarded } from '../internal/error-mapping.js';
import { commandResources } from './command-resources.js';
import { QueuedPipeline } from './queued-pipeline.js';
import { RedisWatchError } from './redis-watch.error.js';

interface RecordedCommand {
  readonly name: string;
  readonly args: unknown[];
  resolve(value: unknown): void;
  reject(error: unknown): void;
}

type CommanderMethods = Record<string, (...args: unknown[]) => unknown>;

class CommandRecorder {
  private readonly commands: RecordedCommand[] = [];

  readonly client = new Proxy({} as Redis, {
    get: (_, name) =>
      typeof name === 'string' && name !== 'then'
        ? (...args: unknown[]) => this.record(name, args)
        : undefined,
  });

  record(name: string, args: unknown[]): Promise<unknown> {
    return new Promise((resolve, reject) => this.commands.push({ name, args, resolve, reject }));
  }

  async replay(commander: ChainableCommander): Promise<void> {
    const commands = this.commands.splice(0);
    try {
      const methods = commander as unknown as CommanderMethods;
      for (const { name, args } of commands) methods[name]?.(...args);
      const replies = await commander.exec();
      if (replies === null) throw new RedisWatchError();
      commands.forEach((command, index) => {
        const [error, value] = replies[index] ?? [null, undefined];
        if (error === null) command.resolve(value);
        else command.reject(error);
      });
    } catch (error) {
      for (const command of commands) command.reject(error);
      throw error;
    }
  }
}

export function recordedPipeline(createCommander: () => ChainableCommander, logger: Logger): QueuedPipeline {
  const recorder = new CommandRecorder();
  return new QueuedPipeline({
    resources: commandResources(new PinnedConnection(recorder.client), logger),
    submit: (invoke) => invoke(),
    call: (command, args) => guarded(() => recorder.record('call', [command, ...args])),
    flush: () => recorder.replay(createCommander()),
  });
}
