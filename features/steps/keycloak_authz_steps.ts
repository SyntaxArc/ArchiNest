import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import type { AuthzPolicy, AuthzResource, AuthzScope, AuthzSettings } from '@archinest/keycloak';
import { captureError } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';
import { adapterOf, currentUserId } from './keycloak_adapter_steps.js';

export async function clientUuid(world: ScenarioContext, client: string): Promise<string> {
  return (await adapterOf(world).clients.getByClientId(client)).id;
}

export async function existingRealmRoleId(world: ScenarioContext, name: string): Promise<string> {
  const { roles } = adapterOf(world);
  if (world.has('kc.mock')) await captureError(() => roles.createRealm({ name }));
  return (await roles.getRealm(name)).id ?? '';
}

export async function holdDefaultRole(world: ScenarioContext): Promise<void> {
  if (!world.has('kc.mock')) return;
  await existingRealmRoleId(world, 'offline_access');
  await adapterOf(world).roleMappings.assignRealmRoles(currentUserId(world), ['offline_access']);
}

Given('I enable authorization services for client {string}', async function (this: ScenarioContext, client: string) {
  const { clients } = adapterOf(this);
  const found = await clients.getByClientId(client);
  await clients.update(found.id, { ...found, authorizationServicesEnabled: true });
});

When('I get authorization settings for client {string}', async function (this: ScenarioContext, client: string) {
  const id = await clientUuid(this, client);
  this.store('error', await captureError(async () => this.store('kc.settings', await adapterOf(this).authorization.getSettings(id))));
});

Then('the authorization settings request should succeed', function (this: ScenarioContext) {
  assert.equal(this.get('error'), undefined);
  assert.ok(this.require<AuthzSettings>('kc.settings'));
});

When('I create the authorization scope {string} for client {string}', async function (this: ScenarioContext, scope: string, client: string) {
  const id = await clientUuid(this, client);
  this.store(`kc.authz.scope.${scope}`, await adapterOf(this).authzScopes.create(id, { name: scope }));
});

When(
  'I create the authorization resource {string} with scope {string} for client {string}',
  async function (this: ScenarioContext, resource: string, scope: string, client: string) {
    const id = await clientUuid(this, client);
    const created = await adapterOf(this).authzResources.create(id, { name: resource, scopes: [{ name: scope }] });
    this.store(`kc.authz.resource.${resource}`, created);
  },
);

When(
  'I create the role policy {string} for realm role {string} on client {string}',
  async function (this: ScenarioContext, policy: string, role: string, client: string) {
    const id = await clientUuid(this, client);
    const { authzPolicies } = adapterOf(this);
    const roleId = await existingRealmRoleId(this, role);
    const created = await authzPolicies.createRolePolicy(id, {
      name: policy,
      logic: 'POSITIVE',
      decisionStrategy: 'UNANIMOUS',
      roles: [{ id: roleId, required: false }],
    });
    this.store(`kc.authz.policy.${policy}`, created);
  },
);

When('I create the client policy {string} for client {string}', async function (this: ScenarioContext, policy: string, client: string) {
  const id = await clientUuid(this, client);
  const created = await adapterOf(this).authzPolicies.createClientPolicy(id, {
    name: policy,
    logic: 'POSITIVE',
    decisionStrategy: 'UNANIMOUS',
    clients: [id],
  });
  this.store(`kc.authz.policy.${policy}`, created);
});

When(
  'I create the scope permission {string} on resource {string} scope {string} policy {string} for client {string}',
  async function (this: ScenarioContext, permission: string, resource: string, scope: string, policy: string, client: string) {
    const id = await clientUuid(this, client);
    const created = await adapterOf(this).authzPermissions.createScopeBased(id, {
      name: permission,
      type: 'scope',
      logic: 'POSITIVE',
      decisionStrategy: 'UNANIMOUS',
      resources: [this.require<AuthzResource>(`kc.authz.resource.${resource}`)._id ?? ''],
      scopes: [this.require<AuthzScope>(`kc.authz.scope.${scope}`).id ?? ''],
      policies: [this.require<AuthzPolicy>(`kc.authz.policy.${policy}`).id ?? ''],
    });
    this.store(`kc.authz.permission.${permission}`, created);
  },
);

function names(items: { name?: string }[]): (string | undefined)[] {
  return items.map((item) => item.name);
}

Then(
  'the authorization objects of client {string} are listed as scope {string}, resource {string}, policies {string} and permission {string}',
  async function (this: ScenarioContext, client: string, scope: string, resource: string, policies: string, permission: string) {
    const id = await clientUuid(this, client);
    const adapter = adapterOf(this);
    assert.ok(names(await adapter.authzScopes.list(id)).includes(scope));
    assert.ok(names(await adapter.authzResources.list(id)).includes(resource));
    const listed = names(await adapter.authzPolicies.list(id));
    for (const policy of policies.split(',')) assert.ok(listed.includes(policy), policy);
    assert.ok(names(await adapter.authzPermissions.list(id)).includes(permission));
    const rolePolicy = this.require<AuthzPolicy>(`kc.authz.policy.${policies.split(',')[0]}`);
    assert.ok((rolePolicy.roles ?? []).length > 0);
    assert.deepEqual((await adapter.authzPolicies.listClientPolicies(id))[0]?.clients, [id]);
    assert.ok(names((await adapter.authorization.getSettings(id)).resources ?? []).includes(resource));
  },
);

When(
  'I set the description of scope permission {string} to {string} for client {string}',
  async function (this: ScenarioContext, permission: string, description: string, client: string) {
    const id = await clientUuid(this, client);
    const permissionId = this.require<AuthzPolicy>(`kc.authz.permission.${permission}`).id ?? '';
    await adapterOf(this).authzPermissions.updateScopeBased(id, permissionId, {
      id: permissionId,
      name: permission,
      type: 'scope',
      logic: 'POSITIVE',
      decisionStrategy: 'UNANIMOUS',
      description,
    });
  },
);

Then(
  'the scope permission {string} of client {string} has description {string} and its policies and scopes are readable',
  async function (this: ScenarioContext, permission: string, client: string, description: string) {
    const id = await clientUuid(this, client);
    const permissionId = this.require<AuthzPolicy>(`kc.authz.permission.${permission}`).id ?? '';
    const { authzPermissions, authzPolicies } = adapterOf(this);
    assert.equal((await authzPermissions.getScopeBased(id, permissionId)).description, description);
    assert.ok((await authzPolicies.listAssociatedPolicies(id, permissionId)).length > 0);
    assert.ok((await authzPolicies.listScopes(id, permissionId)).length > 0);
    assert.ok((await authzPolicies.listResources(id, permissionId)).length > 0);
  },
);

When(
  'I delete the authorization policy {string} and resource {string} of client {string}',
  async function (this: ScenarioContext, policy: string, resource: string, client: string) {
    const id = await clientUuid(this, client);
    await adapterOf(this).authzPolicies.delete(id, this.require<AuthzPolicy>(`kc.authz.policy.${policy}`).id ?? '');
    await adapterOf(this).authzResources.delete(id, this.require<AuthzResource>(`kc.authz.resource.${resource}`)._id ?? '');
  },
);

Then(
  'the policy {string} and resource {string} of client {string} no longer exist',
  async function (this: ScenarioContext, policy: string, resource: string, client: string) {
    const id = await clientUuid(this, client);
    assert.ok(!names(await adapterOf(this).authzPolicies.list(id)).includes(policy));
    assert.ok(!names(await adapterOf(this).authzResources.list(id)).includes(resource));
  },
);

When(
  'I protect the resource {string} with scope {string} for the realm role {string} on client {string}',
  async function (this: ScenarioContext, resource: string, scope: string, role: string, client: string) {
    const id = await clientUuid(this, client);
    const { authzScopes, authzResources, authzPolicies, authzPermissions } = adapterOf(this);
    const scopeCreated = await authzScopes.create(id, { name: scope });
    const created = await authzResources.create(id, { name: resource, type: 'document', scopes: [{ name: scope }] });
    const roleId = await existingRealmRoleId(this, role);
    const policy = await authzPolicies.createRolePolicy(id, {
      name: `${resource}-${role}-policy`,
      logic: 'POSITIVE',
      decisionStrategy: 'UNANIMOUS',
      roles: [{ id: roleId, required: false }],
    });
    await authzPermissions.createScopeBased(id, {
      name: `${resource}-${scope}`,
      type: 'scope',
      logic: 'POSITIVE',
      decisionStrategy: 'UNANIMOUS',
      resources: [created._id ?? ''],
      scopes: [scopeCreated.id ?? ''],
      policies: [policy.id ?? ''],
    });
  },
);
