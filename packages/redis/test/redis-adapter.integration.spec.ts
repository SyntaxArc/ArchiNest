import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RedisConfigSection } from '@archinest/core';
import { RedisAdapter } from '../src/index.js';
import { redisServer } from '../../../test-support/index.js';
import { describePortContract } from './support/contract/index.js';

const redis = await redisServer();
const redisUrl = redis?.value;

afterAll(async () => {
  await redis?.stop();
});

function configFor(url: string): RedisConfigSection {
  const parsed = new URL(url);
  const config = new RedisConfigSection();
  config.MASTER_HOST = parsed.hostname;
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

  describe('with RESP2', () => {
    const resp2: { adapter?: RedisAdapter } = {};

    beforeAll(async () => {
      const config = configFor(redisUrl as string);
      config.PROTOCOL = 2;
      config.CLIENT_NAME = 'archinest-resp2';
      resp2.adapter = new RedisAdapter(config);
      await resp2.adapter.connect();
    });

    afterAll(async () => {
      await resp2.adapter?.close();
    });

    describePortContract('RedisAdapter (RESP2)', () => ({ port: resp2.adapter as RedisAdapter }));

    it('names the connection', async () => {
      const reply = await (resp2.adapter as RedisAdapter).client.call('CLIENT', 'GETNAME');

      expect(reply).toBe('archinest-resp2');
    });
  });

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
