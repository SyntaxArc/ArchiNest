import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import type { UmaPolicy, UmaResource } from '@archinest/keycloak';
import { captureError } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';
import { adapterOf } from './keycloak_adapter_steps.js';
import { holdDefaultRole } from './keycloak_authz_steps.js';
import { realmAdministratorOf } from './keycloak_realms_extra_steps.js';

function resourceId(world: ScenarioContext, name: string): string {
  return world.require<UmaResource>(`kc.uma.resource.${name}`)._id ?? '';
}

function policyId(world: ScenarioContext, name: string): string {
  return world.require<UmaPolicy>(`kc.uma.policy.${name}`).id ?? '';
}

When('I create the UMA resource set {string} with scope {string}', async function (this: ScenarioContext, name: string, scope: string) {
  const created = await adapterOf(this).uma.createResource({ name, scopes: [scope], type: 'document', ownerManagedAccess: true });
  this.store(`kc.uma.resource.${name}`, created);
});

Then('the UMA resource set {string} is typed, owned by the client and listed', async function (this: ScenarioContext, name: string) {
  const created = this.require<UmaResource>(`kc.uma.resource.${name}`);
  const { uma } = adapterOf(this);
  assert.ok(created._id && created.owner?.id);
  assert.deepEqual((created.resource_scopes ?? created.scopes ?? []).map((scope) => scope.name), ['view']);
  assert.equal(created.ownerManagedAccess, true);
  const read = await uma.getResource(created._id);
  assert.equal(read.name, name);
  assert.equal(read.type, 'document');
  assert.ok((await uma.listResourceIds()).includes(created._id));
  assert.ok((await uma.listResources()).some((resource) => resource.name === name));
});

When(
  'I create the UMA policy {string} for realm role {string} on resource set {string}',
  async function (this: ScenarioContext, policy: string, role: string, name: string) {
    const created = await adapterOf(this).uma.createPolicy(resourceId(this, name), {
      name: policy,
      description: 'viewers',
      scopes: ['view'],
      roles: [role],
    });
    this.store(`kc.uma.policy.${policy}`, created);
  },
);

When(
  'I set the description of UMA policy {string} on resource set {string} to {string}',
  async function (this: ScenarioContext, policy: string, _name: string, description: string) {
    const { roles } = this.require<UmaPolicy>(`kc.uma.policy.${policy}`);
    await adapterOf(this).uma.updatePolicy(policyId(this, policy), {
      id: policyId(this, policy),
      name: policy,
      type: 'uma',
      description,
      scopes: ['view'],
      ...(roles === undefined ? {} : { roles }),
    });
  },
);

Then(
  'querying UMA policies of resource set {string} returns {string} with description {string}',
  async function (this: ScenarioContext, name: string, policy: string, description: string) {
    const policies = await adapterOf(this).uma.queryPolicies({ resource: resourceId(this, name) });
    const match = policies.find((item) => item.name === policy);
    assert.equal(match?.description, description);
    assert.deepEqual(match?.scopes, ['view']);
    assert.ok(match?.owner);
  },
);

Then('a UMA permission ticket for resource {string} scope {string} is issued', async function (this: ScenarioContext, name: string, scope: string) {
  assert.ok((await adapterOf(this).uma.createPermissionTicket([{ resource: name, scope }])).ticket);
});

When('I delete the UMA policy {string} and resource set {string}', async function (this: ScenarioContext, policy: string, name: string) {
  await adapterOf(this).uma.deletePolicy(policyId(this, policy));
  await adapterOf(this).uma.deleteResource(resourceId(this, name));
});

Then('the UMA resource set {string} no longer exists', async function (this: ScenarioContext, name: string) {
  assert.ok(!(await adapterOf(this).uma.listResourceIds()).includes(resourceId(this, name)));
});

When('I remember the user {string} with password {string} for the UMA checks', async function (this: ScenarioContext, username: string, password: string) {
  await holdDefaultRole(this);
  this.store('kc.uma.user', { username, password });
});

function permission(value: string): { resource: string; scope: string } {
  const [resource = '', scope = ''] = value.split('#');
  return { resource, scope };
}

Then(
  'UMA permissions_check answers true for {string} and {string} together and false when {string} is added',
  async function (this: ScenarioContext, first: string, second: string, denied: string) {
    const { username, password } = this.require<{ username: string; password: string }>('kc.uma.user');
    const { oidc, uma } = adapterOf(this);
    const { accessToken } = await oidc.getToken(username, password);
    assert.equal(await uma.permissionsCheck(accessToken, [permission(first), permission(second)]), true);
    assert.equal(await uma.permissionsCheck(accessToken, [first, second, denied].map(permission)), false);
    assert.equal(await uma.permissionsCheck(accessToken, []), true);
  },
);

Then(
  'creating the realm {string} again with skip_exists reports it as existing and without skip_exists fails',
  async function (this: ScenarioContext, realm: string) {
    const { realms } = realmAdministratorOf(this);
    assert.equal((await realms.create({ realm })).status, 'already_exists');
    const error = await captureError(() => realms.create({ realm }, false));
    assert.equal((error as Error).constructor.name, 'KeycloakResourceExistsError');
  },
);
