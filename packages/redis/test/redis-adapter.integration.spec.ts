import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RedisAdapter, RedisConfigSection } from '../src/index.js';
import { describePortContract } from './support/port-contract.js';

const redisUrl = process.env['ARCHINEST_TEST_REDIS_URL'];

function configFor(url: string): RedisConfigSection {
  const parsed = new URL(url);
  const config = new RedisConfigSection();
  config.HOST = parsed.hostname;
  config.PORT = Number(parsed.port || 6379);
  config.DATABASE = Number(parsed.pathname.replace('/', '') || 0);
  return config;
}

describe.skipIf(redisUrl === undefined)('RedisAdapter against a real server', () => {
  const holder: { adapter?: RedisAdapter } = {};

  beforeAll(async () => {
    holder.adapter = new RedisAdapter(configFor(redisUrl as string));
    await holder.adapter.connect();
  });

  afterAll(async () => {
    await holder.adapter?.close();
  });

  describePortContract('RedisAdapter', () => ({ port: holder.adapter as RedisAdapter }));

  it('reports a down health check for an unreachable server', async () => {
    const config = configFor(redisUrl as string);
    config.PORT = 1;
    config.SOCKET_TIMEOUT = 0.3;
    const adapter = new RedisAdapter(config);

    const health = await adapter.check();

    expect(health['redis']?.status).toBe('down');
    await adapter.close();
  });

  it('maps a connection failure to CacheUnavailableError', async () => {
    const config = configFor(redisUrl as string);
    config.PORT = 1;
    const adapter = new RedisAdapter(config);

    await expect(adapter.connect()).rejects.toMatchObject({ code: 'CACHE_UNAVAILABLE' });
    await adapter.close();
  });
});
