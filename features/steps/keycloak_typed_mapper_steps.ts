import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { oidcAudienceMapper, oidcHardcodedClaimMapper } from '@archinest/core';
import type { ScenarioContext } from '../scenario_context.js';
import { adapterOf, ignoringErrors } from './keycloak_adapter_steps.js';

interface ScopeMapper {
  scopeId: string;
  mapperId: string;
}

async function clientUuid(world: ScenarioContext, client: string): Promise<string> {
  return (await adapterOf(world).clients.getByClientId(client)).id;
}

async function exampleToken(world: ScenarioContext, client: string): Promise<Record<string, unknown>> {
  const { clients, clientEvaluation } = adapterOf(world);
  const id = await clientUuid(world, client);
  const query = world.has('kc.mock') ? {} : { userId: (await clients.getServiceAccountUser(id)).id };
  return clientEvaluation.generateAccessToken(id, query);
}

function claim(name: string, value: string) {
  return { claimName: name, claimValue: value, jsonTypeLabel: 'String' };
}

When(
  'I add a typed hardcoded claim mapper {string} with claim {string} and value {string} to the client scope {string} assigned to client {string}',
  async function (this: ScenarioContext, mapper: string, name: string, value: string, scope: string, client: string) {
    const { clientScopes, protocolMappers } = adapterOf(this);
    const scopeId = await clientScopes.create({ name: scope });
    this.onCleanup(ignoringErrors(() => clientScopes.delete(scopeId)));
    const mapperId = await protocolMappers.addWithConfig('client-scope', scopeId, mapper, oidcHardcodedClaimMapper, claim(name, value));
    this.store('kc.scopeMapper', { scopeId, mapperId });
    await clientScopes.addToClient(await clientUuid(this, client), scopeId, 'default');
  },
);

Then('the typed mapper config is read back and the example token of client {string} carries claim {string} as {string}', async function (this: ScenarioContext, client: string, name: string, value: string) {
  const { scopeId, mapperId } = this.require<ScopeMapper>('kc.scopeMapper');
  assert.ok(mapperId.length > 0);
  const config = await adapterOf(this).protocolMappers.getConfig('client-scope', scopeId, mapperId, oidcHardcodedClaimMapper);
  assert.equal(config.claimName, name);
  assert.equal(config.claimValue, value);
  assert.equal(config.accessTokenClaim, true);
  assert.equal((await exampleToken(this, client))[name], value);
});

When('I change the typed mapper to value {string}', async function (this: ScenarioContext, value: string) {
  const { scopeId, mapperId } = this.require<ScopeMapper>('kc.scopeMapper');
  const { protocolMappers } = adapterOf(this);
  const config = await protocolMappers.getConfig('client-scope', scopeId, mapperId, oidcHardcodedClaimMapper);
  await protocolMappers.updateConfig('client-scope', scopeId, mapperId, 'typed-claim-mapper', oidcHardcodedClaimMapper, {
    ...config,
    claimValue: value,
  });
});

When(
  'I add a typed audience mapper for client {string} and a typed claim mapper {string} with claim {string} and value {string} to client {string}',
  async function (this: ScenarioContext, audience: string, mapper: string, name: string, value: string, client: string) {
    const { protocolMappers } = adapterOf(this);
    const id = await clientUuid(this, client);
    const audienceId = await protocolMappers.addWithConfig('client', id, 'typed-audience', oidcAudienceMapper, {
      includedClientAudience: audience,
    });
    const claimId = await protocolMappers.addWithConfig('client', id, mapper, oidcHardcodedClaimMapper, claim(name, value));
    this.store('kc.clientMappers', { id, audienceId, claimId });
  },
);

Then(
  'the typed client mappers are read back, updated and the example token of client {string} shows claim {string} as {string} and audience {string}',
  async function (this: ScenarioContext, client: string, name: string, value: string, audience: string) {
    const { protocolMappers } = adapterOf(this);
    const { id, audienceId, claimId } = this.require<{ id: string; audienceId: string; claimId: string }>('kc.clientMappers');
    assert.ok(audienceId.length > 0 && claimId.length > 0);
    assert.equal((await protocolMappers.getConfig('client', id, audienceId, oidcAudienceMapper)).includedClientAudience, audience);
    const token = await exampleToken(this, client);
    assert.equal(token[name], value);
    assert.ok([token['aud']].flat().includes(audience));
    await protocolMappers.updateConfig('client', id, claimId, 'typed-client-claim', oidcHardcodedClaimMapper, claim(name, 'changed'));
    assert.equal((await exampleToken(this, client))[name], 'changed');
  },
);
