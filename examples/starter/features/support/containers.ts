import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer } from '@testcontainers/redis';
import type { StartedRedisContainer } from '@testcontainers/redis';

const run = promisify(execFile);
const require = createRequire(import.meta.url);

export interface DatabaseEnvironment {
  POSTGRES__HOST: string;
  POSTGRES__PORT: string;
  POSTGRES__USERNAME: string;
  POSTGRES__PASSWORD: string;
  POSTGRES__DATABASE: string;
}

export class PostgresContainer {
  private running = true;

  private constructor(private readonly started: StartedPostgreSqlContainer) {}

  static async start(): Promise<PostgresContainer> {
    return new PostgresContainer(await new PostgreSqlContainer('postgres:17-alpine').start());
  }

  get environment(): DatabaseEnvironment {
    return {
      POSTGRES__HOST: this.started.getHost(),
      POSTGRES__PORT: String(this.started.getPort()),
      POSTGRES__USERNAME: this.started.getUsername(),
      POSTGRES__PASSWORD: this.started.getPassword(),
      POSTGRES__DATABASE: this.started.getDatabase(),
    };
  }

  get connectionUri(): string {
    return this.started.getConnectionUri();
  }

  async migrate(): Promise<void> {
    const prisma = require.resolve('prisma/build/index.js');
    await run(process.execPath, [prisma, 'migrate', 'deploy'], {
      env: { ...process.env, ...this.environment },
    });
  }

  async stop(): Promise<void> {
    if (!this.running) return;
    this.running = false;
    await this.started.stop();
  }
}

export interface CacheEnvironment {
  REDIS__MASTER_HOST: string;
  REDIS__PORT: string;
}

export class RedisServer {
  private running = true;

  private constructor(private readonly started: StartedRedisContainer) {}

  static async start(): Promise<RedisServer> {
    return new RedisServer(await new RedisContainer('redis:7.4-alpine').start());
  }

  get environment(): CacheEnvironment {
    return { REDIS__MASTER_HOST: this.started.getHost(), REDIS__PORT: String(this.started.getPort()) };
  }

  async stop(): Promise<void> {
    if (!this.running) return;
    this.running = false;
    await this.started.stop();
  }
}
