import type { Logger } from '@nestjs/common';
import type { ChainableCommander, Redis } from 'ioredis';
import { RedisCommands } from '../adapters/redis-commands.js';
import { PinnedConnection } from '../internal/connection.js';
import { guarded } from '../internal/error-mapping.js';
import type { RedisPipeline } from '../ports/pipeline.types.js';
import { queuedPipeline } from './queued-pipeline.js';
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

export function recordedPipeline(createCommander: () => ChainableCommander, logger: Logger): RedisPipeline {
  const recorder = new CommandRecorder();
  return queuedPipeline({
    commands: new RedisCommands(new PinnedConnection(recorder.client), logger),
    submit: (invoke) => invoke(),
    call: (command, args) => guarded(() => recorder.record('call', [command, ...args])),
    flush: () => recorder.replay(createCommander()),
  });
}
