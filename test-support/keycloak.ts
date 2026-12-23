import { join, resolve } from 'node:path';
import { GenericContainer, Wait } from 'testcontainers';
import { testImage } from '../scripts/test-images.js';
import { acquire, environmentValue } from './environment.js';
import type { Service } from './environment.js';

const realmFile = join(resolve(import.meta.dirname, '..'), 'packages/keycloak/test/fixtures/realm.json');
const REALM = 'archinest';

async function startKeycloak(): Promise<Service<string>> {
  const container = await new GenericContainer(testImage('KEYCLOAK'))
    .withEnvironment({ KC_BOOTSTRAP_ADMIN_USERNAME: 'admin', KC_BOOTSTRAP_ADMIN_PASSWORD: 'admin' })
    .withCommand(['start-dev', '--import-realm', '--http-enabled=true', '--features=organization,authzen'])
    .withCopyFilesToContainer([{ source: realmFile, target: '/opt/keycloak/data/import/realm.json' }])
    .withExposedPorts(8080)
    .withWaitStrategy(Wait.forHttp(`/realms/${REALM}/.well-known/openid-configuration`, 8080).forStatusCode(200))
    .withStartupTimeout(240_000)
    .start();
  const url = `http://${container.getHost()}:${container.getMappedPort(8080)}`;
  return {
    value: url,
    stop: async () => {
      await container.stop();
    },
  };
}

export function keycloakServer(): Promise<Service<string> | undefined> {
  return acquire('keycloak', environmentValue('ARCHINEST_TEST_KEYCLOAK_URL'), startKeycloak);
}
