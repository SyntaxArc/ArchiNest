import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import type { Server, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Redis } from 'ioredis';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CacheTimeoutError, CacheUnavailableError, RedisConfigSection, RedisMode } from '@archinest/core';
import { RedisAdapter } from '../adapters/redis.adapter.js';
import { createRedisClients } from './connection.js';
import { failFastOnMissingSocket, insecureSettings, startHealthChecks } from './resilience.js';

const cleanups: (() => unknown)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'redis-'));
  cleanups.push(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

async function silentServer(path: string): Promise<{ received: string[] }> {
  const received: string[] = [];
  const sockets: Socket[] = [];
  const server: Server = createServer((socket) => {
    sockets.push(socket);
    socket.on('data', (data) => {
      for (const command of data.toString().split(/\*\d+\r\n/).filter((part) => part !== '')) {
        const [name = '', argument = ''] = command.split('\r\n').filter((_, index) => index % 2 === 1);
        const verb = name.toLowerCase();
        if (verb === 'get') received.push(argument);
        else if (verb === 'hello') socket.write('%1\r\n$5\r\nproto\r\n:3\r\n');
        else if (verb === 'info') socket.write('$11\r\nloading:0\r\n\r\n');
        else socket.write('+OK\r\n');
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(path, resolve));
  cleanups.push(() => {
    for (const socket of sockets) socket.destroy();
    server.close();
  });
  return { received };
}

function socketConfig(path: string): RedisConfigSection {
  const config = new RedisConfigSection();
  config.UNIX_SOCKET_PATH = path;
  config.SOCKET_TIMEOUT = 0.05;
  return config;
}

describe('unix socket', () => {
  it('connects through the socket path', () => {
    const { writer, reader } = createRedisClients(socketConfig('/run/redis.sock'));

    expect((writer as Redis).options.path).toBe('/run/redis.sock');
    expect(reader).toBe(writer);
    writer.disconnect();
  });

  it('turns keepalive off when asked', () => {
    const config = new RedisConfigSection();
    config.SOCKET_KEEPALIVE = false;
    const { writer } = createRedisClients(config);

    expect((writer as Redis).options.keepAlive).toBeNull();
    writer.disconnect();
  });

  it('skips retries while the socket file is missing', () => {
    const directory = temporaryDirectory();
    const path = join(directory, 'redis.sock');
    const client = new Redis({ path, lazyConnect: true, maxRetriesPerRequest: 4 });
    failFastOnMissingSocket(client, path);

    client.options.retryStrategy?.(1);
    expect(client.options.maxRetriesPerRequest).toBe(0);

    writeFileSync(path, '');
    client.options.retryStrategy?.(2);
    expect(client.options.maxRetriesPerRequest).toBe(4);
  });

  it('fails a command at once when the socket is missing', async () => {
    const config = socketConfig(join(temporaryDirectory(), 'absent.sock'));
    config.RETRY.ATTEMPTS = 4;
    config.RETRY.BACKOFF_BASE = 5;
    config.RETRY.BACKOFF_CAP = 5;
    config.RETRY.FAIL_FAST_MISSING_SOCKET = true;
    const adapter = new RedisAdapter(config);
    cleanups.push(() => adapter.close());

    await expect(adapter.strings.get('key')).rejects.toThrow(CacheUnavailableError);
  });
});

describe('retry on timeout', () => {
  it.each([
    [false, 1],
    [true, 3],
  ])('sends a timed out command again only when enabled (%s)', async (enabled, sends) => {
    const path = join(temporaryDirectory(), 'redis.sock');
    const server = await silentServer(path);
    const config = socketConfig(path);
    config.RETRY.ON_TIMEOUT = enabled;
    config.RETRY.ATTEMPTS = 2;
    const adapter = new RedisAdapter(config);
    cleanups.push(() => adapter.close());
    await adapter.connect();

    await expect(adapter.strings.get('key')).rejects.toThrow(CacheTimeoutError);
    expect(server.received).toHaveLength(sends);
  });
});

describe('health checks', () => {
  it('reconnects a client that stops answering', async () => {
    vi.useFakeTimers();
    cleanups.push(() => vi.useRealTimers());
    const node = { status: 'ready', ping: vi.fn().mockRejectedValue(new Error('Command timed out')), disconnect: vi.fn() };

    const stop = startHealthChecks([node as unknown as Redis], 10);
    await vi.advanceTimersByTimeAsync(10_000);
    stop();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(node.ping).toHaveBeenCalledTimes(1);
    expect(node.disconnect).toHaveBeenCalledWith(true);
  });
});

describe('insecureSettings', () => {
  it('is empty by default', () => {
    expect(insecureSettings(new RedisConfigSection())).toEqual([]);
  });

  it('names credentials without TLS and an ignored database', () => {
    const config = new RedisConfigSection();
    config.MODE = RedisMode.Cluster;
    config.PASSWORD = 'secret';
    config.DATABASE = 2;

    expect(insecureSettings(config)).toEqual([
      expect.stringContaining('without TLS'),
      expect.stringContaining('DATABASE'),
    ]);
  });

  it('names a disabled hostname check', () => {
    const config = new RedisConfigSection();
    config.TLS.IS_ENABLED = true;
    config.TLS.CHECK_HOSTNAME = false;

    expect(insecureSettings(config)).toEqual([expect.stringContaining('CHECK_HOSTNAME')]);
  });
});
