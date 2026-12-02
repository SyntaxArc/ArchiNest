import 'reflect-metadata';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { CacheError, RedisConfigSection } from '@archinest/core';
import { RedisAdapter } from '../src/index.js';
import { redisTlsServer } from '../../../test-support/index.js';

const tls = await redisTlsServer();
const tlsPort = tls?.value.port;
const tlsDirectory = tls?.value.directory;

afterAll(async () => {
  await tls?.stop();
});

function secure(host: string): RedisConfigSection {
  const config = new RedisConfigSection();
  config.HOST = host;
  config.PORT = Number(tlsPort);
  config.SSL = true;
  config.SOCKET_CONNECT_TIMEOUT = 2;
  return config;
}

describe.skipIf(tlsPort === undefined || tlsDirectory === undefined)('RedisAdapter over TLS', () => {
  const certificate = (name: string): string => join(tlsDirectory as string, name);

  async function connected(config: RedisConfigSection): Promise<RedisAdapter> {
    const adapter = new RedisAdapter(config);
    await adapter.connect();
    return adapter;
  }

  it('connects when the server certificate chains to the configured CA', async () => {
    const config = secure('localhost');
    config.SSL_CA_CERTS = certificate('ca.crt');
    const adapter = await connected(config);

    expect(await adapter.ping()).toBe(true);
    await adapter.strings.set('tls-key', 'secret');
    expect(await adapter.strings.get('tls-key')).toBe('secret');
    await adapter.close();
  });

  it('authenticates with a client certificate', async () => {
    const config = secure('localhost');
    config.SSL_CA_CERTS = certificate('ca.crt');
    config.SSL_CERTFILE = certificate('client.crt');
    config.SSL_KEYFILE = certificate('client.key');
    const adapter = await connected(config);

    expect(await adapter.ping()).toBe(true);
    await adapter.close();
  });

  it('refuses an untrusted server certificate', async () => {
    const adapter = new RedisAdapter(secure('localhost'));

    await expect(adapter.connect()).rejects.toBeInstanceOf(CacheError);
    await adapter.close();
  });

  it('verifies the host name unless told not to', async () => {
    const strict = secure('127.0.0.1');
    strict.SSL_CA_CERTS = certificate('ca.crt');
    const rejected = new RedisAdapter(strict);
    await expect(rejected.connect()).rejects.toBeInstanceOf(CacheError);
    await rejected.close();

    const relaxed = secure('127.0.0.1');
    relaxed.SSL_CA_CERTS = certificate('ca.crt');
    relaxed.SSL_CHECK_HOSTNAME = false;
    const adapter = await connected(relaxed);
    expect(await adapter.ping()).toBe(true);
    await adapter.close();
  });
});
