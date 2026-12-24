import 'reflect-metadata';
import { KeycloakConfigSection } from '@archinest/core';
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest';
import { KeycloakAdapter } from '../../src/index.js';
import { FakeKeycloakServer } from '../fake-keycloak-server.js';
import type { FakeHandler, FakeReply } from '../fake-keycloak-server.js';

export const server = new FakeKeycloakServer();
export const ADMIN = '/admin/realms/r';
export const TOKEN_PATH = '/realms/r/protocol/openid-connect/token';
export const MASTER_TOKEN_PATH = '/realms/master/protocol/openid-connect/token';

export let adapter: KeycloakAdapter;
export let issued = 0;

export function makeConfig(
  overrides: Partial<KeycloakConfigSection> = {},
  admin: Partial<KeycloakConfigSection['ADMIN']> = {},
): KeycloakConfigSection {
  const config = Object.assign(new KeycloakConfigSection(), {
    SERVER_URL: server.url,
    REALM_NAME: 'r',
    CLIENT_ID: 'app',
    CLIENT_SECRET_KEY: 'secret',
    MAX_RETRIES: 0,
    TIMEOUT: 2,
    ...overrides,
  });
  Object.assign(config.ADMIN, {
    IS_ENABLED: true,
    REALM_NAME: 'r',
    CLIENT_ID: 'admin-client',
    CLIENT_SECRET_KEY: 'admin-secret',
    ...admin,
  });
  return config;
}

export function serveAdminTokens(path = TOKEN_PATH, expiresIn = 300): void {
  server.on('POST', path, () => {
    issued += 1;
    return { body: { access_token: `admin-token-${issued}`, expires_in: expiresIn, token_type: 'Bearer' } };
  });
}

export function admin(method: string, path: string, reply: FakeReply | FakeHandler = { status: 204 }): void {
  server.on(method, `${ADMIN}${path}`, reply);
}

export function lastAdminRequest() {
  const request = server.requests.filter((candidate) => candidate.path.startsWith('/admin')).at(-1);
  if (request === undefined) throw new Error('no admin request recorded');
  return request;
}

export function replaceAdapter(config: KeycloakConfigSection): void {
  adapter.onModuleDestroy();
  adapter = new KeycloakAdapter(config);
}

export function installAdminHarness(): void {
  beforeAll(async () => {
    await server.start();
  });

  afterAll(async () => {
    await server.stop();
  });

  beforeEach(() => {
    server.reset();
    issued = 0;
    serveAdminTokens();
    adapter = new KeycloakAdapter(makeConfig());
  });

  afterEach(() => {
    adapter.onModuleDestroy();
  });
}
