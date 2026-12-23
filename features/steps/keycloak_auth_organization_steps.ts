import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';
import { randomUUID } from 'node:crypto';
import { oidcOrganizationMembershipMapper } from '@archinest/core';
import type { AuthenticatedUser } from '@archinest/keycloak';
import type { ScenarioContext } from '../scenario_context.js';
import { adapterOf, ignoringErrors } from './keycloak_adapter_steps.js';
import { accessTokenOf, callGuarded, guardOptions, guardReply } from './keycloak_auth_guard_endpoint.js';

type Memberships = Record<string, string>;

function memberships(world: ScenarioContext): Memberships {
  return world.require<Memberships>('kc.memberships');
}

async function mapOrganizationClaim(world: ScenarioContext, withIds: boolean): Promise<void> {
  if (world.has('kc.mock')) return;
  const { clients, clientScopes, protocolMappers } = adapterOf(world);
  const scope = await clientScopes.getByName('organization');
  const mappers = await protocolMappers.list('client-scope', scope.id);
  const mapper = mappers.find((item) => item.protocolMapper === oidcOrganizationMembershipMapper.protocolMapper);
  assert.ok(mapper?.id, 'the organization scope has no membership mapper');
  await protocolMappers.updateConfig('client-scope', scope.id, mapper.id, mapper.name, oidcOrganizationMembershipMapper, {
    claimName: 'organization',
    addOrganizationId: withIds,
    addOrganizationAttributes: withIds,
    addOrganizationDomain: withIds,
    accessTokenClaim: false,
    idTokenClaim: false,
    userinfoTokenClaim: true,
  });
  const client = await clients.getByClientId('archinest-app');
  await clientScopes.addToClient(client.id, scope.id, 'optional');
}

Given(
  'user {string} belongs to {int} organizations with organization IDs enabled in UserInfo',
  async function (this: ScenarioContext, username: string, count: number) {
    const adapter = adapterOf(this);
    const [user] = await adapter.users.search({ username, exact: true });
    const created: Memberships = {};
    for (let index = 0; index < count; index += 1) {
      const alias = `scope-${randomUUID().slice(0, 12)}`;
      const id = await adapter.organizations.create({
        name: alias,
        alias,
        attributes: { plan: ['team'] },
        domains: [{ name: `${alias}.example.com` }],
      });
      this.onCleanup(ignoringErrors(() => adapter.organizations.delete(id)));
      await adapter.organizations.addUser(user?.id ?? '', id);
      created[alias] = id;
    }
    this.store('kc.memberships', created);
    await mapOrganizationClaim(this, true);
  },
);

Given('the default organization requirement is {word}', function (this: ScenarioContext, required: string) {
  guardOptions(this).defaultRequireOrganization = required === 'true';
});

Given('the organization requirement of the guard is {string}', function (this: ScenarioContext, required: string) {
  if (required !== 'default') guardOptions(this).requireOrganization = required === 'true';
});

async function requestedScope(world: ScenarioContext, scope: string): Promise<string> {
  const aliases = scope === 'personal' ? [] : Object.keys(memberships(world));
  if (scope === 'aliases' || scope === 'aliases-selected') await mapOrganizationClaim(world, false);
  if (scope === 'personal') return 'openid';
  if (scope === 'selected' || scope === 'aliases-selected') return `openid organization:${aliases[0]}`;
  if (scope === 'multiple') return ['openid', ...aliases.map((alias) => `organization:${alias}`)].join(' ');
  return 'openid organization:*';
}

When('user {string} obtains a token with organization scope {string}', async function (this: ScenarioContext, username: string, scope: string) {
  const requested = await requestedScope(this, scope);
  const { oidc } = adapterOf(this);
  const tokens = await oidc.getToken(username, 'pass123', { scope: requested });
  assert.equal((await oidc.getTokenInfo(tokens.accessToken))['organization'], undefined);
  this.store(`kc.token.${username}`, tokens.accessToken);
});

When('the organization nest guard is called for user {string}', async function (this: ScenarioContext, username: string) {
  await callGuarded(this, '/organizations', accessTokenOf(this, username));
});

Then('the organization guard outcome is {string}', function (this: ScenarioContext, outcome: string) {
  const reply = guardReply(this);
  assert.equal(reply.status, outcome === 'accepted' ? 200 : 403, JSON.stringify(reply.body));
});

Given('the organizations have these attributes', async function (this: ScenarioContext, table: DataTable) {
  const { organizations } = adapterOf(this);
  const attributes = Object.fromEntries(
    table.hashes().map((row) => [row['attribute'] ?? '', JSON.parse(row['values'] ?? '[]') as string[]]),
  );
  this.store('kc.attributes', attributes);
  for (const id of Object.values(memberships(this))) {
    const current = await organizations.get(id);
    await organizations.update(id, { ...current, attributes });
  }
});

Then('organization DTOs expose the configured attributes and preserve them when serialized', function (this: ScenarioContext) {
  assert.equal(guardReply(this).status, 200, JSON.stringify(guardReply(this).body));
  const attributes = this.require<Record<string, string[]>>('kc.attributes');
  const user = this.require<AuthenticatedUser>('kc.guard.user');
  const served = guardReply(this).body?.['organizations'] as Record<string, Record<string, unknown>>;
  assert.deepEqual(Object.keys(user.organizations).sort(), Object.keys(memberships(this)).sort());
  for (const [alias, organization] of Object.entries(user.organizations)) {
    assert.equal(organization.id, memberships(this)[alias]);
    for (const [name, values] of Object.entries(attributes)) {
      assert.deepEqual(organization[name], values);
      assert.deepEqual(served[alias]?.[name], values);
    }
  }
});

When('the nest endpoint resolves ownership using {string} for user {string}', async function (this: ScenarioContext, resolver: string, username: string) {
  await callGuarded(this, resolver === 'explicit' ? '/owner' : '/parties', accessTokenOf(this, username));
});

Then('the authenticated ownership outcome is {string} for user {string}', async function (this: ScenarioContext, outcome: string, username: string) {
  const reply = guardReply(this);
  assert.equal(reply.status, outcome === 'denied' ? 403 : 200, JSON.stringify(reply.body));
  if (outcome === 'denied') return;
  const owner = (reply.body?.['owner'] ?? reply.body) as Record<string, unknown>;
  assert.equal(owner['type'], outcome);
  const [user] = await adapterOf(this).users.search({ username, exact: true });
  assert.equal(owner['ownerId'], outcome === 'USER' ? user?.id : Object.values(memberships(this))[0]);
});
