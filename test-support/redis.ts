import { GenericContainer, Wait } from 'testcontainers';
import { testImage } from '../scripts/test-images.js';
import { acquire, environmentValue } from './environment.js';
import type { Service } from './environment.js';

async function startRedis(): Promise<Service<string>> {
  const container = await new GenericContainer(testImage('REDIS'))
    .withExposedPorts(6379)
    .withWaitStrategy(Wait.forLogMessage(/Ready to accept connections/))
    .withStartupTimeout(60_000)
    .start();
  const url = `redis://${container.getHost()}:${container.getMappedPort(6379)}/0`;
  return {
    value: url,
    stop: async () => {
      await container.stop();
    },
  };
}

export function redisServer(): Promise<Service<string> | undefined> {
  return acquire('redis', environmentValue('ARCHINEST_TEST_REDIS_URL'), startRedis);
}
