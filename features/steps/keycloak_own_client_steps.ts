import assert from 'node:assert/strict';
import { Given } from '@cucumber/cucumber';
import { KeycloakMock } from '@archinest/keycloak';
import { oidcAudienceMapper } from '@archinest/core';
import type { ScenarioContext } from '../scenario_context.js';
import { adapterOf, ignoringErrors, newAdapter } from './keycloak_adapter_steps.js';

const SECRET = 'cov-secret';

async function configureOwnClient(world: ScenarioContext, adapterType: string, clientId: string): Promise<void> {
  world.store('kc.clientId', clientId);
  if (adapterType === 'mock') {
    const mock = new KeycloakMock({ realm: 'archinest', clientId, clientSecret: SECRET });
    world.store('kc.mock', mock);
    world.store('kc.adapter', mock);
    return;
  }
  assert.equal(adapterType, 'container', `unsupported adapter type ${adapterType}`);
  const { clients, protocolMappers } = adapterOf(world);
  const id = await clients.create({
    clientId,
    secret: SECRET,
    publicClient: false,
    serviceAccountsEnabled: true,
    directAccessGrantsEnabled: true,
  });
  world.onCleanup(ignoringErrors(() => clients.delete(id)));
  await protocolMappers.addWithConfig('client', id, `audience-${clientId}`, oidcAudienceMapper, {
    includedClientAudience: clientId,
    idTokenClaim: false,
    accessTokenClaim: true,
  });
  world.store('kc.adapter', newAdapter(world, { CLIENT_ID: clientId, CLIENT_SECRET_KEY: SECRET }));
}

Given('a configured {word} Keycloak adapter for the new client {string}', async function (this: ScenarioContext, adapterType: string, clientId: string) {
  await configureOwnClient(this, adapterType, clientId);
});

Given('a configured {word} Keycloak adapter for the new client {string} via {word}', async function (this: ScenarioContext, adapterType: string, clientId: string, via: string) {
  assert.ok(adapterType !== 'mock' || via === 'direct', 'the Keycloak mock is not reached through Envoy');
  this.store('kc.via', via);
  await configureOwnClient(this, adapterType, clientId);
});
