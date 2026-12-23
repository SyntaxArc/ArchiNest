import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import type { ScenarioContext } from '../scenario_context.js';
import { adapterOf, expectFailure, ignoringErrors } from './keycloak_adapter_steps.js';
import { expectValueOrDisabled } from './keycloak_disabled_feature.js';

async function roleId(world: ScenarioContext, name: string): Promise<string> {
  return (await adapterOf(world).roles.getRealm(name)).id ?? '';
}

Given('I create a realm role named {string} with description {string}', async function (this: ScenarioContext, name: string, description: string) {
  const { roles } = adapterOf(this);
  await roles.createRealm({ name, description });
  this.onCleanup(ignoringErrors(() => roles.deleteRealm(name)));
});

When('I update the role {string} by its id and add {string} as a composite', async function (this: ScenarioContext, role: string, child: string) {
  const { roles, rolesById } = adapterOf(this);
  const id = await roleId(this, role);
  this.store('kc.roleId', id);
  assert.equal((await rolesById.get(id)).id, id);
  await rolesById.update(id, { name: role, description: 'updated' });
  await rolesById.addComposites(id, [await roles.getRealm(child)]);
});

Then('the role {string} by id has description {string} and lists {string} as composite', async function (this: ScenarioContext, role: string, description: string, child: string) {
  const { rolesById, clients } = adapterOf(this);
  const id = await roleId(this, role);
  const fetched = await rolesById.get(id);
  assert.equal(fetched.description, description);
  assert.equal(fetched.composite, true);
  assert.ok((await rolesById.listComposites(id)).some((item) => item.name === child));
  assert.ok((await rolesById.listRealmComposites(id)).some((item) => item.name === child));
  const application = await clients.getByClientId('archinest-app');
  assert.deepEqual(await rolesById.listClientComposites(id, application.id), []);
});

Then('the management permissions of the role {string} by id are readable or report the disabled feature', async function (this: ScenarioContext, role: string) {
  const id = await roleId(this, role);
  await expectValueOrDisabled(() => adapterOf(this).rolesById.getManagementPermissions(id));
});

When('I remove {string} from the composite {string} and delete the role {string} by its id', async function (this: ScenarioContext, child: string, role: string, _again: string) {
  const { roles, rolesById } = adapterOf(this);
  const id = await roleId(this, role);
  await rolesById.removeComposites(id, [await roles.getRealm(child)]);
  this.store('kc.remainingComposites', await rolesById.listComposites(id));
  await rolesById.delete(id);
});

Then('the composite was removed and the role no longer exists by id', async function (this: ScenarioContext) {
  assert.deepEqual(this.require('kc.remainingComposites'), []);
  await expectFailure(() => adapterOf(this).rolesById.get(this.require<string>('kc.roleId')), 'KeycloakResourceNotFoundError');
});
