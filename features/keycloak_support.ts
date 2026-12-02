import { KeycloakConfigSection } from '@archinest/core';
import { KeycloakAdapter } from '@archinest/keycloak';
import type { CreateUserInput, KeycloakPort, TokenSet } from '@archinest/keycloak';
import { ContainerManager, KeycloakTestContainer } from './test_containers.js';
import { captureError } from './test_helpers.js';
import type { ScenarioContext } from './scenario_context.js';

export const REALM = KeycloakTestContainer.realm;

export function keycloakConfig(overrides: Partial<KeycloakConfigSection> = {}): KeycloakConfigSection {
  const config = new KeycloakConfigSection();
  config.SERVER_URL = ContainerManager.get('keycloak').serverUrl;
  config.REALM = REALM;
  config.CLIENT_ID = 'archinest-app';
  config.CLIENT_SECRET = 'app-secret';
  config.ADMIN_REALM = REALM;
  config.ADMIN_CLIENT_ID = 'archinest-admin';
  config.ADMIN_CLIENT_SECRET = 'admin-secret';
  config.MAX_RETRIES = 0;
  config.TIMEOUT_SECONDS = 20;
  return Object.assign(config, overrides);
}

export function newAdapter(world: ScenarioContext, overrides: Partial<KeycloakConfigSection> = {}): KeycloakAdapter {
  const adapter = new KeycloakAdapter(keycloakConfig(overrides));
  world.onCleanup(() => adapter.onModuleDestroy());
  return adapter;
}

export function adapterOf(world: ScenarioContext): KeycloakPort {
  if (!world.has('kc.adapter')) world.store('kc.adapter', newAdapter(world));
  return world.require<KeycloakPort>('kc.adapter');
}

export async function createUser(world: ScenarioContext, input: CreateUserInput): Promise<string> {
  const adapter = adapterOf(world);
  const id = await adapter.users.create({
    email: `${input.username}@example.com`,
    firstName: 'Test',
    lastName: 'User',
    ...input,
  });
  world.onCleanup(async () => {
    await captureError(() => adapter.users.delete(id));
  });
  world.store('kc.userId', id);
  world.store('kc.username', input.username);
  if (input.password !== undefined) world.store('kc.password', input.password);
  return id;
}

export async function loginAs(world: ScenarioContext, username: string, password: string, scope?: string): Promise<TokenSet> {
  const tokens = await adapterOf(world).oidc.getToken(username, password, scope === undefined ? {} : { scope });
  world.store('kc.tokens', tokens);
  return tokens;
}

export function currentTokens(world: ScenarioContext): TokenSet {
  return world.require<TokenSet>('kc.tokens');
}

export function currentUserId(world: ScenarioContext): string {
  return world.require<string>('kc.userId');
}

export function unreachableConfig(): KeycloakConfigSection {
  return keycloakConfig({ SERVER_URL: 'http://localhost:9', TIMEOUT_SECONDS: 2, MAX_RETRIES: 0 });
}

export async function expectFailure(action: () => unknown, name: string): Promise<void> {
  const error = await captureError(action);
  if (!(error instanceof Error)) throw new Error(`expected ${name} but the operation succeeded`);
  if (error.constructor.name !== name) throw new Error(`expected ${name} but received ${error.constructor.name}: ${error.message}`);
}

export function ignoringErrors(action: () => Promise<unknown>): () => Promise<void> {
  return async () => {
    await captureError(action);
  };
}
