import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { oidcAudienceMapper } from '@archinest/core';
import type { KeycloakClientScope, KeycloakPort, KeycloakProtocolMapper } from '@archinest/keycloak';
import { captureError } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';
import { adapterOf, ignoringErrors } from './keycloak_adapter_steps.js';

const SCOPE = 'coverage-scope';

type Action = (adapter: KeycloakPort, world: ScenarioContext, client: string) => Promise<unknown>;

function scopeId(world: ScenarioContext): string {
  return world.require<string>('kc.scopeId');
}

async function uuid(adapter: KeycloakPort, client: string): Promise<string> {
  return (await adapter.clients.getByClientId(client)).id;
}

function step(pattern: string, action: Action): void {
  const takesClient = pattern.includes('{string}');
  const run = async function (this: ScenarioContext, client: string): Promise<void> {
    this.store('error', await captureError(async () => this.store('kc.result', await action(adapterOf(this), this, client))));
  };
  const withoutClient = async function (this: ScenarioContext): Promise<void> {
    await run.call(this, '');
  };
  When(pattern, takesClient ? run : withoutClient);
}

async function addScopeMapper(adapter: KeycloakPort, world: ScenarioContext, client: string): Promise<string> {
  const id = await adapter.protocolMappers.addWithConfig('client-scope', scopeId(world), 'coverage-mapper', oidcAudienceMapper, {
    includedClientAudience: client,
  });
  world.store('kc.scopeMapperId', id);
  return id;
}

async function addClientMapper(adapter: KeycloakPort, world: ScenarioContext, client: string): Promise<string> {
  const owner = await uuid(adapter, client);
  const id = await adapter.protocolMappers.addWithConfig('client', owner, 'coverage-client-mapper', oidcAudienceMapper, {
    includedClientAudience: client,
  });
  world.store('kc.clientMapper', { owner, id });
  return id;
}

step('I create a coverage client scope', async (adapter, world) => {
  const id = await adapter.clientScopes.create({ name: SCOPE, description: 'coverage' });
  world.onCleanup(ignoringErrors(() => adapter.clientScopes.delete(id)));
  world.store('kc.scopeId', id);
  return id;
});
step('I list all client scopes', (adapter) => adapter.clientScopes.list());
step('I get the coverage client scope by id', (adapter, world) => adapter.clientScopes.get(scopeId(world)));
step('I get the coverage client scope by name', (adapter) => adapter.clientScopes.getByName(SCOPE));
step('I update the coverage client scope description', (adapter, world) =>
  adapter.clientScopes.update(scopeId(world), { description: 'updated' }),
);
step('I add a mapper to the coverage client scope for client {string}', addScopeMapper);
step('I list mappers on the coverage client scope', (adapter, world) => adapter.protocolMappers.list('client-scope', scopeId(world)));
step('I update the coverage client scope mapper', async (adapter, world) => {
  const mapperId = world.require<string>('kc.scopeMapperId');
  const current = await adapter.protocolMappers.get('client-scope', scopeId(world), mapperId);
  await adapter.protocolMappers.update('client-scope', scopeId(world), mapperId, {
    ...current,
    config: { ...current.config, 'id.token.claim': 'true' },
  });
});
step('I delete the coverage client scope mapper', (adapter, world) =>
  adapter.protocolMappers.delete('client-scope', scopeId(world), world.require<string>('kc.scopeMapperId')),
);
step('I add a mapper to client {string}', addClientMapper);
step('I list mappers on client {string}', async (adapter, _world, client) =>
  adapter.protocolMappers.list('client', await uuid(adapter, client)),
);
step('I update the coverage client mapper', async (adapter, world) => {
  const { owner, id } = world.require<{ owner: string; id: string }>('kc.clientMapper');
  const current = await adapter.protocolMappers.get('client', owner, id);
  await adapter.protocolMappers.update('client', owner, id, { ...current, config: { ...current.config, 'id.token.claim': 'true' } });
});
step('I remove the coverage client mapper', async (adapter, world) => {
  const { owner, id } = world.require<{ owner: string; id: string }>('kc.clientMapper');
  await adapter.protocolMappers.delete('client', owner, id);
});

for (const assignment of ['default', 'optional'] as const) {
  step(`I list ${assignment} client scopes for client {string}`, async (adapter, _world, client) =>
    adapter.clientScopes.listForClient(await uuid(adapter, client), assignment),
  );
  step(`I add the coverage scope as ${assignment} for client {string}`, async (adapter, world, client) =>
    adapter.clientScopes.addToClient(await uuid(adapter, client), scopeId(world), assignment),
  );
  step(`I remove the coverage scope from ${assignment} scopes for client {string}`, async (adapter, world, client) =>
    adapter.clientScopes.removeFromClient(await uuid(adapter, client), scopeId(world), assignment),
  );
  step(`I list realm ${assignment} client scopes`, (adapter) => adapter.clientScopes.listRealmDefaults(assignment));
  step(`I add the coverage scope to realm ${assignment} scopes`, (adapter, world) =>
    adapter.clientScopes.addRealmDefault(scopeId(world), assignment),
  );
  step(`I remove the coverage scope from realm ${assignment} scopes`, (adapter, world) =>
    adapter.clientScopes.removeRealmDefault(scopeId(world), assignment),
  );
}
step('I delete the coverage client scope', (adapter, world) => adapter.clientScopes.delete(scopeId(world)));

function succeeded(world: ScenarioContext): void {
  assert.equal(world.get('error'), undefined);
}

for (const outcome of [
  'client scope creation',
  'getting the coverage client scope by id',
  'getting the coverage client scope by name',
  'updating the coverage client scope',
  'adding a mapper to the coverage client scope',
  'listing client scope mappers',
  'updating the coverage client scope mapper',
  'deleting the coverage client scope mapper',
  'adding a client mapper',
  'listing client mappers',
  'updating the coverage client mapper',
  'removing the coverage client mapper',
  'listing default client scopes',
  'adding default client scope',
  'removing default client scope',
  'listing optional client scopes',
  'adding optional client scope',
  'removing optional client scope',
  'listing realm default client scopes',
  'adding realm default client scope',
  'removing realm default client scope',
  'listing realm optional client scopes',
  'adding realm optional client scope',
  'removing realm optional client scope',
  'deleting the coverage client scope',
]) {
  Then(`${outcome} should succeed`, function (this: ScenarioContext) {
    succeeded(this);
  });
}

Then('the client scopes list should succeed', function (this: ScenarioContext) {
  succeeded(this);
  assert.ok(this.require<KeycloakClientScope[]>('kc.result').some((scope) => scope.name === SCOPE));
});

for (const resource of ['coverage scope mapper', 'coverage client mapper']) {
  Then(`the ${resource} creation result has the id of the new resource`, async function (this: ScenarioContext) {
    succeeded(this);
    const id = this.require<string>('kc.result');
    const mappers: KeycloakProtocolMapper[] =
      resource === 'coverage scope mapper'
        ? await adapterOf(this).protocolMappers.list('client-scope', scopeId(this))
        : await adapterOf(this).protocolMappers.list('client', this.require<{ owner: string }>('kc.clientMapper').owner);
    assert.ok(mappers.some((mapper) => mapper.id === id));
  });
}
