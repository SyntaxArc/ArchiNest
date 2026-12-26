import type { Logger } from '@nestjs/common';
import type { RedisConnection } from './connection.js';
import type { Constructor } from './mixin.js';

export class CommandBase {
  constructor(
    protected readonly connection: RedisConnection,
    protected readonly logger: Logger,
  ) {}
}

export type CommandHost = Constructor<CommandBase>;
