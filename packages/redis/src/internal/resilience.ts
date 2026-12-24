import { existsSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { Cluster, Command } from 'ioredis';
import type { Redis } from 'ioredis';
import { RedisMode } from '@archinest/core';
import type { RedisConfigSection } from '@archinest/core';
import { buildRetryStrategy } from './connection.js';

type Client = Redis | Cluster;

type Send = (command: Command, ...rest: unknown[]) => unknown;

const DEFAULT_ATTEMPTS = 3;
const TIMEOUT_MESSAGE = 'Command timed out';

export function failFastOnMissingSocket(client: Redis, path: string): void {
  const { options } = client;
  const configured = options.maxRetriesPerRequest;
  const delay = options.retryStrategy;
  options.retryStrategy = (times: number) => {
    options.maxRetriesPerRequest = existsSync(path) ? configured : 0;
    return delay?.(times);
  };
}

function copyOf(command: Command): Command {
  const { replyEncoding } = command as unknown as { replyEncoding?: BufferEncoding | null };
  return new Command(command.name, command.args, { replyEncoding: replyEncoding ?? null });
}

export function retryTimedOutCommands(client: Client, config: RedisConfigSection): void {
  const target = client as unknown as { sendCommand: Send };
  const send: Send = target.sendCommand.bind(client);
  const attempts = config.RETRY.ATTEMPTS ?? DEFAULT_ATTEMPTS;
  const backoff = buildRetryStrategy(config);
  const tracked = new WeakSet<Command>();
  const attempt = async (command: Command, retries: number, rest: unknown[]): Promise<unknown> => {
    tracked.add(command);
    try {
      return await send(command, ...rest);
    } catch (error) {
      const isTimeout = error instanceof Error && error.message === TIMEOUT_MESSAGE;
      if (!isTimeout || retries >= attempts) throw error;
      await sleep(Number(backoff?.(retries + 1) ?? 0));
      return attempt(copyOf(command), retries + 1, rest);
    }
  };
  target.sendCommand = (command, ...rest) => {
    const isStreamed = rest[0] !== undefined && rest[0] !== null;
    return isStreamed || tracked.has(command) ? send(command, ...rest) : attempt(command, 0, rest);
  };
}

function nodesOf(client: Client): Redis[] {
  return client instanceof Cluster ? client.nodes('all') : [client];
}

async function probe(node: Redis): Promise<void> {
  if (node.status !== 'ready') return;
  try {
    await node.ping();
  } catch (error) {
    if (error instanceof Error && error.name === 'ReplyError') return;
    node.disconnect(true);
  }
}

export function startHealthChecks(clients: readonly Client[], seconds: number): () => void {
  if (seconds <= 0) return () => undefined;
  const timer = setInterval(() => {
    for (const node of clients.flatMap(nodesOf)) void probe(node);
  }, seconds * 1000);
  timer.unref();
  return () => clearInterval(timer);
}

export function insecureSettings(config: RedisConfigSection): string[] {
  const warnings: string[] = [];
  const hasCredentials = config.USERNAME !== '' || config.PASSWORD !== '';
  if (hasCredentials && !config.TLS.IS_ENABLED && config.UNIX_SOCKET_PATH === '') {
    warnings.push('Redis credentials are configured without TLS; they are sent in clear text');
  }
  if (config.TLS.IS_ENABLED && !config.TLS.CHECK_HOSTNAME) {
    warnings.push('REDIS__TLS__CHECK_HOSTNAME is disabled; the server identity is not verified');
  }
  if (config.MODE === RedisMode.Cluster && config.DATABASE !== 0) {
    warnings.push('REDIS__DATABASE is ignored in cluster mode');
  }
  return warnings;
}
