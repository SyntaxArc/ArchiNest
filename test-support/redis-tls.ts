import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GenericContainer, Wait } from 'testcontainers';
import { testImage } from '../scripts/test-images.js';
import { generateRedisCertificates } from './certificates.js';
import { acquire, environmentValue } from './environment.js';
import type { Service } from './environment.js';

export interface RedisTlsServer {
  readonly port: number;
  readonly directory: string;
}

const files = ['ca.crt', 'server.crt', 'server.key'] as const;

async function startTlsRedis(): Promise<Service<RedisTlsServer>> {
  const authority = generateRedisCertificates();
  try {
    const container = await new GenericContainer(testImage('REDIS'))
      .withCopyContentToContainer(
        files.map((name) => ({ content: readFileSync(join(authority.directory, name)), target: `/tls/${name}`, mode: 0o644 })),
      )
      .withCommand([
        'redis-server', '--port', '0', '--tls-port', '6379',
        '--tls-cert-file', '/tls/server.crt', '--tls-key-file', '/tls/server.key', '--tls-ca-cert-file', '/tls/ca.crt',
        '--tls-auth-clients', 'optional',
      ])
      .withExposedPorts(6379)
      .withWaitStrategy(Wait.forLogMessage(/Ready to accept connections/))
      .withStartupTimeout(60_000)
      .start();
    const value = { port: container.getMappedPort(6379), directory: authority.directory };
    return {
      value,
      stop: async () => {
        await container.stop();
        authority.remove();
      },
    };
  } catch (error) {
    authority.remove();
    throw error;
  }
}

export function redisTlsServer(): Promise<Service<RedisTlsServer> | undefined> {
  const port = environmentValue('ARCHINEST_TEST_REDIS_TLS_PORT');
  const directory = environmentValue('ARCHINEST_TEST_REDIS_TLS_DIR');
  const override = port !== undefined && directory !== undefined ? { port: Number(port), directory } : undefined;
  return acquire('redis tls', override, startTlsRedis);
}
