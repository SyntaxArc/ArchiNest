import assert from 'node:assert/strict';
import { Given } from '@cucumber/cucumber';
import { KeycloakMock } from '@archinest/keycloak';
import type { ScenarioContext } from '../scenario_context.js';
import { adapterOf, ignoringErrors, newAdapter } from './keycloak_adapter_steps.js';

const SECRET = 'cov-secret';

Given('a configured {word} Keycloak adapter for the new client {string}', async function (this: ScenarioContext, adapterType: string, clientId: string) {
  this.store('kc.clientId', clientId);
  if (adapterType === 'mock') {
    const mock = new KeycloakMock({ realm: 'archinest', clientId, clientSecret: SECRET });
    this.store('kc.mock', mock);
    this.store('kc.adapter', mock);
    return;
  }
  assert.equal(adapterType, 'container', `unsupported adapter type ${adapterType}`);
  const { clients } = adapterOf(this);
  const id = await clients.create({
    clientId,
    secret: SECRET,
    publicClient: false,
    serviceAccountsEnabled: true,
    directAccessGrantsEnabled: true,
  });
  this.onCleanup(ignoringErrors(() => clients.delete(id)));
  this.store('kc.adapter', newAdapter(this, { CLIENT_ID: clientId, CLIENT_SECRET: SECRET }));
});
