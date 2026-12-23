import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import type { KeycloakRole, MapperOwner } from '@archinest/keycloak';
import type { ScenarioContext } from '../scenario_context.js';
import { adapterOf, currentUserId, ignoringErrors } from './keycloak_adapter_steps.js';

function names(roles: KeycloakRole[] | undefined): string[] {
  return (roles ?? []).map((role) => role.name);
}

function mapped(world: ScenarioContext): { realmRole: string; clientRole: string; client: string; uuid: string } {
  return world.require('kc.mapping');
}

When('I create the realm role {string} and the client role {string} of client {string}', async function (this: ScenarioContext, realmRole: string, clientRole: string, client: string) {
  const { roles, clients } = adapterOf(this);
  await roles.createRealm({ name: realmRole });
  this.onCleanup(ignoringErrors(() => roles.deleteRealm(realmRole)));
  await roles.createClient(client, { name: clientRole });
  this.store('kc.mapping', { realmRole, clientRole, client, uuid: (await clients.getByClientId(client)).id });
});

Then('the user {string} gets, lists and loses the realm and client roles through role mappings', async function (this: ScenarioContext, _username: string) {
  const { roleMappings } = adapterOf(this);
  const id = currentUserId(this);
  const { realmRole, clientRole, client } = mapped(this);
  assert.ok(names(await roleMappings.listUserRealmRoles(id, 'available')).includes(realmRole));
  await roleMappings.assignRealmRoles(id, [realmRole]);
  assert.ok(names(await roleMappings.listUserRealmRoles(id)).includes(realmRole));
  assert.ok(names(await roleMappings.listUserRealmRoles(id, 'composite')).includes(realmRole));
  assert.ok(!names(await roleMappings.listUserRealmRoles(id, 'available')).includes(realmRole));
  assert.ok(names(await roleMappings.listUserClientRoles(id, client, 'available')).includes(clientRole));
  await roleMappings.assignClientRoles(id, client, [clientRole]);
  assert.ok(names(await roleMappings.listUserClientRoles(id, client)).includes(clientRole));
  assert.ok(names(await roleMappings.listUserClientRoles(id, client, 'composite')).includes(clientRole));
  const all = await roleMappings.getForUser(id);
  assert.ok(all.realmRoles.includes(realmRole) && all.clientRoles[client]?.includes(clientRole));
  await roleMappings.unassignRealmRoles(id, [realmRole]);
  assert.ok(!names(await roleMappings.listUserRealmRoles(id)).includes(realmRole));
  await roleMappings.unassignClientRoles(id, client, [clientRole]);
  assert.ok(!names(await roleMappings.listUserClientRoles(id, client)).includes(clientRole));
});

Then('the group {string} lists the role mappings it lacked before', async function (this: ScenarioContext, group: string) {
  const { roleMappings, groups } = adapterOf(this);
  const { realmRole, client } = mapped(this);
  const id = await groups.create(group);
  this.onCleanup(ignoringErrors(() => groups.delete(id)));
  await roleMappings.assignGroupRealmRoles(id, [realmRole]);
  assert.ok((await roleMappings.getForGroup(id)).realmRoles.includes(realmRole));
  assert.ok(names(await roleMappings.listGroupRealmRoles(id, 'composite')).includes(realmRole));
  assert.ok(!names(await roleMappings.listGroupRealmRoles(id, 'available')).includes(realmRole));
  assert.ok(Array.isArray(await roleMappings.listGroupClientRoles(id, client, 'available')));
});

Then('the client scope {string} and the client map scopes to the realm and client roles', async function (this: ScenarioContext, scope: string) {
  const { clientScopes, scopeMappings, clients, roles } = adapterOf(this);
  const { realmRole, clientRole, client, uuid } = mapped(this);
  const scopeId = await clientScopes.create({ name: scope });
  this.onCleanup(ignoringErrors(() => clientScopes.delete(scopeId)));
  const realm = await roles.getRealm(realmRole);
  const owned = await roles.getClient(client, clientRole);
  const exercise = async (owner: MapperOwner, ownerId: string, withClientRoles: boolean): Promise<void> => {
    assert.ok(names(await scopeMappings.listRealmRoles(owner, ownerId, 'available')).includes(realmRole));
    await scopeMappings.addRealmRoles(owner, ownerId, [realm]);
    assert.ok(names(await scopeMappings.listRealmRoles(owner, ownerId)).includes(realmRole));
    assert.ok(names(await scopeMappings.listRealmRoles(owner, ownerId, 'composite')).includes(realmRole));
    assert.ok(!names(await scopeMappings.listRealmRoles(owner, ownerId, 'available')).includes(realmRole));
    if (withClientRoles) {
      assert.ok(names(await scopeMappings.listClientRoles(owner, ownerId, uuid, 'available')).includes(clientRole));
      await scopeMappings.addClientRoles(owner, ownerId, uuid, [owned]);
      assert.ok(names(await scopeMappings.listClientRoles(owner, ownerId, uuid)).includes(clientRole));
      assert.ok(names(await scopeMappings.listClientRoles(owner, ownerId, uuid, 'composite')).includes(clientRole));
    }
    const mappings = await scopeMappings.get(owner, ownerId);
    assert.ok(names(mappings.realmMappings).includes(realmRole));
    if (withClientRoles) assert.ok(mappings.clientMappings?.[client] !== undefined);
    await scopeMappings.removeRealmRoles(owner, ownerId, [realm]);
    assert.ok(!names(await scopeMappings.listRealmRoles(owner, ownerId)).includes(realmRole));
    if (withClientRoles) {
      await scopeMappings.removeClientRoles(owner, ownerId, uuid, [owned]);
      assert.ok(!names(await scopeMappings.listClientRoles(owner, ownerId, uuid)).includes(clientRole));
    }
  };
  await exercise('client-scope', scopeId, true);
  await clients.update(uuid, { fullScopeAllowed: false });
  await exercise('client', uuid, false);
});
