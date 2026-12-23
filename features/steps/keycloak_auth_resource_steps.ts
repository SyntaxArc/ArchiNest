import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { BaseError } from '@archinest/core';
import type { PermissionPair } from '@archinest/keycloak';
import type { ScenarioContext } from '../scenario_context.js';
import { adapterOf, mockOf } from './keycloak_adapter_steps.js';
import { accessTokenOf, callGuarded, guardedPath, guardOptions, guardReply } from './keycloak_auth_guard_endpoint.js';
import { clientUuid, existingRealmRoleId } from './keycloak_authz_steps.js';

interface Guarded {
  resourceId: string;
  scopeIds: Map<string, string>;
}

async function userId(world: ScenarioContext, username: string): Promise<string> {
  const [user] = await adapterOf(world).users.search({ username, exact: true });
  return user?.id ?? '';
}

function split(value: string): string[] {
  return value.split(',').map((item) => item.trim());
}

Given('the keycloak auth access token of user {string} is obtained with password {string}', async function (this: ScenarioContext, username: string, password: string) {
  const tokens = await adapterOf(this).oidc.getToken(username, password);
  this.store(`kc.token.${username}`, tokens.accessToken);
});

Given(
  'the keycloak auth client {string} guards resource {string} with scopes {string} and grants scope {string} to realm role {string}',
  async function (this: ScenarioContext, client: string, resource: string, scopes: string, granted: string, role: string) {
    const { clients, authzScopes, authzResources, authzPolicies, authzPermissions } = adapterOf(this);
    const found = await clients.getByClientId(client);
    await clients.update(found.id, { ...found, authorizationServicesEnabled: true });
    const id = await clientUuid(this, client);
    const key = `kc.guarded.${client}.${resource}`;
    if (!this.has(key)) {
      const scopeIds = new Map<string, string>();
      for (const name of split(scopes)) scopeIds.set(name, (await authzScopes.create(id, { name })).id ?? '');
      const created = await authzResources.create(id, {
        name: resource,
        type: `urn:${client}:resources:${resource}`,
        scopes: split(scopes).map((name) => ({ name })),
      });
      this.store(key, { resourceId: created._id ?? '', scopeIds } satisfies Guarded);
    }
    const { resourceId, scopeIds } = this.require<Guarded>(key);
    const policy = await authzPolicies.createRolePolicy(id, {
      name: `${resource}-${granted}-${role}-policy`,
      logic: 'POSITIVE',
      decisionStrategy: 'UNANIMOUS',
      roles: [{ id: await existingRealmRoleId(this, role), required: false }],
    });
    const permission = await authzPermissions.createScopeBased(id, {
      name: `${resource}-${granted}`,
      type: 'scope',
      logic: 'POSITIVE',
      decisionStrategy: 'UNANIMOUS',
      resources: [resourceId],
      scopes: [scopeIds.get(granted) ?? ''],
      policies: [policy.id ?? ''],
    });
    this.store(`kc.permission.${client}.${resource}#${granted}`, permission.id ?? '');
  },
);

Given('the keycloak nest auth requires permissions {string}', function (this: ScenarioContext, permissions: string) {
  guardOptions(this).permissions = split(permissions).map((entry) => entry.split('#') as unknown as PermissionPair);
});

Given('the keycloak nest auth guards resource type {string} by path parameter {string}', function (this: ScenarioContext, resourceType: string, param: string) {
  Object.assign(guardOptions(this), { resourceType, param });
});

Given('the keycloak nest auth sets only its resource type to {string}', function (this: ScenarioContext, value: string) {
  guardOptions(this).resourceType = value;
});

Given('the keycloak nest auth sets only its path parameter to {string}', function (this: ScenarioContext, value: string) {
  guardOptions(this).param = value;
});

Given('the keycloak nest auth treats roles {string} as admin roles', function (this: ScenarioContext, roles: string) {
  guardOptions(this).adminRoles = split(roles);
});

Given('the keycloak auth request path parameter {string} is the id of user {string}', async function (this: ScenarioContext, name: string, username: string) {
  guardOptions(this).pathParams = { [name]: await userId(this, username) };
});

When('the keycloak auth nest guard is called with the access token of user {string}', async function (this: ScenarioContext, username: string) {
  await callGuarded(this, guardedPath(this), accessTokenOf(this, username));
});

When('the keycloak auth nest guard is called without credentials', async function (this: ScenarioContext) {
  await callGuarded(this, guardedPath(this));
});

Then('the keycloak auth guard returns the user info of user {string}', async function (this: ScenarioContext, username: string) {
  const reply = guardReply(this);
  assert.equal(reply.status, 200, JSON.stringify(reply.body));
  assert.equal(reply.body?.['username'], username);
  assert.equal(reply.body?.['sub'], await userId(this, username));
});

Then('the keycloak auth call fails with error code {string}', function (this: ScenarioContext, code: string) {
  const failure = this.get('kc.guard.failure');
  if (failure !== undefined) {
    assert.ok(failure instanceof BaseError);
    assert.equal(failure.code, code);
    return;
  }
  assert.equal(guardReply(this).body?.['code'], code, JSON.stringify(guardReply(this).body));
});

Then('the keycloak auth error lists missing permission {string}', function (this: ScenarioContext, permission: string) {
  const details = guardReply(this).body?.['details'] as { missing?: { permissions?: string[] } } | undefined;
  assert.ok(details?.missing?.permissions?.includes(permission), JSON.stringify(details));
});

Given('a mock access token with the subject {string}', async function (this: ScenarioContext, sub: string) {
  this.store(`kc.token.${sub}`, await mockOf(this).issueToken({ sub }));
});

When('the protected identity endpoint is called with the subject {string}', async function (this: ScenarioContext, sub: string) {
  await callGuarded(this, '/owner', accessTokenOf(this, sub));
});

Then('the protected identity endpoint rejects the caller as unauthenticated', function (this: ScenarioContext) {
  const reply = guardReply(this);
  assert.equal(reply.status, 401, JSON.stringify(reply.body));
});

Given('the keycloak auth guard caches remote lookups for {int} seconds', function (this: ScenarioContext, seconds: number) {
  guardOptions(this).cacheTtlSeconds = seconds;
});

When(
  'the keycloak auth permission granting scope {string} on resource {string} of client {string} is deleted',
  async function (this: ScenarioContext, scope: string, resource: string, client: string) {
    const id = await clientUuid(this, client);
    await adapterOf(this).authzPolicies.delete(id, this.require<string>(`kc.permission.${client}.${resource}#${scope}`));
  },
);
