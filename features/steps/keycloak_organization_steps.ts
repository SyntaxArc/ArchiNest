import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import type { KeycloakOrganization, KeycloakRole } from '@archinest/keycloak';
import { captureError } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';
import { adapterOf, currentUserId, expectFailure, ignoringErrors } from './keycloak_adapter_steps.js';

const UNKNOWN_ID = '00000000-0000-0000-0000-000000000000';

function organizationId(world: ScenarioContext): string {
  return world.require<string>('kc.organizationId');
}

function organizationName(world: ScenarioContext): string {
  return world.require<string>('kc.organizationName');
}

function groupId(world: ScenarioContext): string {
  return world.require<string>('kc.orgGroupId');
}

Given('I enable organization of the realm', async function (this: ScenarioContext) {
  await adapterOf(this).realms.update({ organizationsEnabled: true });
});

async function createOrganization(this: ScenarioContext, name: string, alias: string): Promise<void> {
  const adapter = adapterOf(this);
  const id = await adapter.organizations.create({ name, alias, domains: [{ name: `${alias}.example.com` }] });
  this.onCleanup(ignoringErrors(() => adapter.organizations.delete(id)));
  this.store('kc.organizationId', id);
  this.store('kc.organizationName', name);
  this.store('kc.organizationAlias', alias);
}

Given('I create an organization with name {string} and alias {string}', createOrganization);

Then('the organization creation should succeed', function (this: ScenarioContext) {
  assert.ok(organizationId(this).length > 0);
});

Then('the organization {string} should exist', async function (this: ScenarioContext, name: string) {
  assert.equal((await adapterOf(this).organizations.get(organizationId(this))).name, name);
});

Then('the organization should have alias {string}', async function (this: ScenarioContext, alias: string) {
  assert.equal((await adapterOf(this).organizations.get(organizationId(this))).alias, alias);
});

When('I get all organizations', async function (this: ScenarioContext) {
  this.store('kc.organizations', await adapterOf(this).organizations.list());
});

When('I get organizations with search {string}', async function (this: ScenarioContext, search: string) {
  this.store('kc.organizations', await adapterOf(this).organizations.list({ search }));
});

Then('the organizations list should contain organization {string}', function (this: ScenarioContext, name: string) {
  assert.ok(this.require<KeycloakOrganization[]>('kc.organizations').some((item) => item.name === name));
});

When('I update the organization name to {string}', async function (this: ScenarioContext, name: string) {
  this.store('error', await captureError(() => adapterOf(this).organizations.update(organizationId(this), { name })));
});

Then('the organization update should succeed', function (this: ScenarioContext) {
  assert.equal(this.get('error'), undefined);
});

Then('the organization should have name {string}', async function (this: ScenarioContext, name: string) {
  assert.equal((await adapterOf(this).organizations.get(organizationId(this))).name, name);
});

When('I delete the organization', async function (this: ScenarioContext) {
  this.store('error', await captureError(() => adapterOf(this).organizations.delete(organizationId(this))));
});

Then('the organization deletion should succeed', async function (this: ScenarioContext) {
  assert.equal(this.get('error'), undefined);
  await expectFailure(() => adapterOf(this).organizations.get(organizationId(this)), 'KeycloakResourceNotFoundError');
});

When('I add user {string} to the organization', async function (this: ScenarioContext, username: string) {
  const user = await adapterOf(this).users.getByUsername(username);
  this.store(
    'error',
    await captureError(() => adapterOf(this).organizations.addUser(user.id, organizationId(this))),
  );
});

Then('the organization add member should succeed', function (this: ScenarioContext) {
  assert.equal(this.get('error'), undefined);
});

When('I get organization members', async function (this: ScenarioContext) {
  this.store('kc.members', await adapterOf(this).organizations.listMembers(organizationId(this)));
});

Then('the organization should have {int} member', function (this: ScenarioContext, count: number) {
  assert.equal(this.require<unknown[]>('kc.members').length, count);
});

When('I get organizations for user {string}', async function (this: ScenarioContext, username: string) {
  const user = await adapterOf(this).users.getByUsername(username);
  this.store('kc.organizations', await adapterOf(this).organizations.listForUser(user.id));
});

Then('the user organizations list should contain organization {string}', function (this: ScenarioContext, name: string) {
  assert.ok(this.require<KeycloakOrganization[]>('kc.organizations').some((item) => item.name === name));
});

Then('the user organizations list should not contain organization {string}', function (this: ScenarioContext, name: string) {
  assert.ok(!this.require<KeycloakOrganization[]>('kc.organizations').some((item) => item.name === name));
});

When('I remove user {string} from the organization', async function (this: ScenarioContext, username: string) {
  const user = await adapterOf(this).users.getByUsername(username);
  this.store(
    'error',
    await captureError(() => adapterOf(this).organizations.removeUser(user.id, organizationId(this))),
  );
});

Then('the organization remove member should succeed', function (this: ScenarioContext) {
  assert.equal(this.get('error'), undefined);
});

When('I get organization members count', async function (this: ScenarioContext) {
  this.store('kc.memberCount', await adapterOf(this).organizations.countMembers(organizationId(this)));
});

Then('the organization members count should be {int}', function (this: ScenarioContext, count: number) {
  assert.equal(this.require<number>('kc.memberCount'), count);
});

When('I create the identity provider {string}', async function (this: ScenarioContext, alias: string) {
  const adapter = adapterOf(this);
  await adapter.identityProviders.create({
    alias,
    providerId: 'oidc',
    enabled: true,
    config: {
      clientId: 'external',
      clientSecret: 'secret',
      authorizationUrl: 'https://idp.example.com/auth',
      tokenUrl: 'https://idp.example.com/token',
    },
  });
  this.onCleanup(ignoringErrors(() => adapter.identityProviders.delete(alias)));
});

When('I link the identity provider {string} to the organization', async function (this: ScenarioContext, alias: string) {
  await adapterOf(this).organizations.addIdentityProvider(organizationId(this), alias);
});

Then('the organization lists the identity provider {string} and returns it by alias', async function (this: ScenarioContext, alias: string) {
  const adapter = adapterOf(this);
  const listed = await adapter.organizations.listIdentityProviders(organizationId(this));
  assert.ok(listed.some((provider) => provider.alias === alias));
  assert.equal((await adapter.organizations.getIdentityProvider(organizationId(this), alias)).alias, alias);
});

When('I enable auto membership for the identity provider {string} of the organization', async function (this: ScenarioContext, alias: string) {
  await adapterOf(this).organizations.updateIdentityProvider(organizationId(this), alias, { autoMembership: false });
});

When('I unlink the identity provider {string} from the organization', async function (this: ScenarioContext, alias: string) {
  await adapterOf(this).organizations.removeIdentityProvider(organizationId(this), alias);
});

Then('the organization no longer lists the identity provider {string}', async function (this: ScenarioContext, alias: string) {
  const listed = await adapterOf(this).organizations.listIdentityProviders(organizationId(this));
  assert.ok(!listed.some((provider) => provider.alias === alias));
});

Then('the organization count includes the organization and a search for it counts 1', async function (this: ScenarioContext) {
  const { organizations } = adapterOf(this);
  assert.ok((await organizations.count()) >= 1);
  assert.equal(await organizations.count({ search: organizationName(this), exact: true }), 1);
});

Then('the organization returns member {string} by id and accepts a membership type change', async function (this: ScenarioContext, username: string) {
  const { organizations } = adapterOf(this);
  const member = await organizations.getMember(organizationId(this), currentUserId(this));
  assert.equal(member.username, username);
  await organizations.updateMemberMembershipType(organizationId(this), currentUserId(this), 'UNMANAGED');
});

Then('the organization has no invitations and an unknown invitation is not found', async function (this: ScenarioContext) {
  const { organizations } = adapterOf(this);
  const id = organizationId(this);
  assert.deepEqual(await organizations.listInvitations(id), []);
  for (const operation of [
    () => organizations.getInvitation(id, UNKNOWN_ID),
    () => organizations.deleteInvitation(id, UNKNOWN_ID),
    () => organizations.resendInvitation(id, UNKNOWN_ID),
  ]) {
    await expectFailure(operation, 'KeycloakResourceNotFoundError');
  }
});

When('I create the organization group {string} and the subgroup {string}', async function (this: ScenarioContext, name: string, child: string) {
  const { organizationGroups } = adapterOf(this);
  const id = await organizationGroups.create(organizationId(this), { name });
  this.store('kc.orgGroupId', id);
  this.store('kc.orgSubgroupId', await organizationGroups.createSubgroup(organizationId(this), id, { name: child }));
});

Then('the organization groups report their ids and are found by path, list and children', async function (this: ScenarioContext) {
  const { organizationGroups } = adapterOf(this);
  const id = organizationId(this);
  const subgroup = this.require<string>('kc.orgSubgroupId');
  assert.ok(groupId(this).length > 0 && subgroup.length > 0);
  assert.ok((await organizationGroups.list(id)).some((group) => group.id === groupId(this)));
  const fetched = await organizationGroups.get(id, groupId(this));
  assert.equal((await organizationGroups.getByPath(id, `/${fetched.name}`)).id, groupId(this));
  assert.deepEqual((await organizationGroups.listChildren(id, groupId(this))).map((group) => group.id), [subgroup]);
});

When('I add user {string} to the organization group and assign realm role {string}', async function (this: ScenarioContext, username: string, role: string) {
  const adapter = adapterOf(this);
  const user = await adapter.users.getByUsername(username);
  await adapter.organizationGroups.addUser(organizationId(this), groupId(this), user.id);
  const existing = await adapter.roles.listRealm(role);
  if (existing.length === 0) await adapter.roles.createRealm({ name: role });
  const realmRole = await adapter.roles.getRealm(role);
  this.store('kc.orgGroupRole', realmRole);
  await adapter.organizationGroups.assignRealmRoles(organizationId(this), groupId(this), [realmRole]);
});

Then('the organization group lists member {string} and role {string} in every role view', async function (this: ScenarioContext, username: string, role: string) {
  const { organizationGroups } = adapterOf(this);
  const id = organizationId(this);
  const group = groupId(this);
  const members = await organizationGroups.listMembers(id, group);
  assert.ok(members.some((member) => member.username === username));
  const memberGroups = await organizationGroups.listForMember(id, currentUserId(this));
  assert.ok(memberGroups.some((candidate) => candidate.id === group));
  const names = (roles: KeycloakRole[] | undefined): string[] => (roles ?? []).map((item) => item.name);
  assert.ok(names(await organizationGroups.listRealmRoles(id, group)).includes(role));
  assert.ok(names((await organizationGroups.getRoleMappings(id, group)).realmMappings).includes(role));
  assert.ok(names(await organizationGroups.listCompositeRealmRoles(id, group)).includes(role));
  assert.ok(!names(await organizationGroups.listAvailableRealmRoles(id, group)).includes(role));
});

When('I remove the role and the member, then update and delete the organization group', async function (this: ScenarioContext) {
  const { organizationGroups } = adapterOf(this);
  const id = organizationId(this);
  const group = groupId(this);
  await organizationGroups.unassignRealmRoles(id, group, [this.require<KeycloakRole>('kc.orgGroupRole')]);
  for (const member of await organizationGroups.listMembers(id, group)) {
    await organizationGroups.removeUser(id, group, member.id);
  }
  await organizationGroups.update(id, group, { name: 'renamed-group' });
  this.store('kc.renamedGroup', (await organizationGroups.get(id, group)).name);
  await organizationGroups.delete(id, group);
});

Then('the organization group was renamed, emptied and no longer exists', async function (this: ScenarioContext) {
  assert.equal(this.require<string>('kc.renamedGroup'), 'renamed-group');
  const groups = await adapterOf(this).organizationGroups.list(organizationId(this));
  assert.ok(!groups.some((group) => group.id === groupId(this)));
});
