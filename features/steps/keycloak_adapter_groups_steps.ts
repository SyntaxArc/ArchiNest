import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import type { ScenarioContext } from '../scenario_context.js';
import { adapterOf, currentUserId, ignoringErrors } from './keycloak_adapter_steps.js';
import { expectValueOrDisabled } from './keycloak_disabled_feature.js';

const APP = 'archinest-app';

function groupId(world: ScenarioContext): string {
  return world.require<string>('kc.groupId');
}

When('I assign the client role {string} to the group', async function (this: ScenarioContext, role: string) {
  const adapter = adapterOf(this);
  await adapter.roles.createClient(APP, { name: role });
  this.onCleanup(ignoringErrors(() => adapter.roles.deleteClient(APP, role)));
  await adapter.roleMappings.assignGroupClientRoles(groupId(this), APP, [role]);
});

Then('the group should be counted and found by id and by path', async function (this: ScenarioContext) {
  const { groups } = adapterOf(this);
  const group = await groups.get(groupId(this));
  assert.ok((await groups.count()) >= 1);
  assert.equal((await groups.getByPath(group.path)).id, group.id);
});

Then('the child group {string} should be listed under the group', async function (this: ScenarioContext, child: string) {
  const listed = await adapterOf(this).groups.listChildren(groupId(this));
  assert.deepEqual(listed.map((group) => group.name), [child]);
});

Then('the group role views should list {string} and {string}', async function (this: ScenarioContext, realmRole: string, clientRole: string) {
  const { roleMappings, roles } = adapterOf(this);
  const id = groupId(this);
  const names = async (view: Promise<{ name: string }[]>): Promise<string[]> => (await view).map((role) => role.name);
  assert.ok((await names(roleMappings.listGroupRealmRoles(id))).includes(realmRole));
  assert.ok((await names(roleMappings.listGroupRealmRoles(id, 'composite'))).includes(realmRole));
  assert.ok(!(await names(roleMappings.listGroupRealmRoles(id, 'available'))).includes(realmRole));
  assert.ok((await names(roleMappings.listGroupClientRoles(id, APP))).includes(clientRole));
  assert.ok((await names(roleMappings.listGroupClientRoles(id, APP, 'composite'))).includes(clientRole));
  const mappings = await roleMappings.getForGroup(id);
  assert.ok(mappings.realmRoles.includes(realmRole) && mappings.clientRoles[APP]?.includes(clientRole));
  assert.ok((await roles.listGroupsWithRealmRole(realmRole)).some((group) => group.id === id));
  assert.ok((await roles.listGroupsWithClientRole(APP, clientRole)).some((group) => group.id === id));
});

Then('the management permissions of the group are readable or report the disabled feature', async function (this: ScenarioContext) {
  await expectValueOrDisabled(() => adapterOf(this).groups.getManagementPermissions(groupId(this)));
});

When('I unassign the client role {string} from the group', async function (this: ScenarioContext, role: string) {
  const { roleMappings } = adapterOf(this);
  await roleMappings.unassignGroupClientRoles(groupId(this), APP, [role]);
  assert.ok(!(await roleMappings.listGroupClientRoles(groupId(this), APP)).some((item) => item.name === role));
});

Then('the user should have {int} group counted', async function (this: ScenarioContext, count: number) {
  assert.equal(await adapterOf(this).users.countGroups(currentUserId(this)), count);
});
