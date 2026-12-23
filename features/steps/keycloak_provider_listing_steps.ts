import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { captureError } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';
import { adapterOf, ignoringErrors } from './keycloak_adapter_steps.js';
import { expectValueOrDisabled } from './keycloak_disabled_feature.js';

function names(roles: { name?: string }[]): (string | undefined)[] {
  return roles.map((role) => role.name);
}

Then('the authenticator, form and client authenticator providers are listed', async function (this: ScenarioContext) {
  const { authenticators } = adapterOf(this);
  for (const providers of [
    await authenticators.listClientProviders(),
    await authenticators.listFormActionProviders(),
    await authenticators.listFormProviders(),
  ]) {
    assert.ok(providers.length > 0 && providers.every((provider) => provider.id !== undefined));
  }
  const described = Object.values(await authenticators.getPerClientConfigDescription());
  assert.ok(described.length > 0 && described.every(Array.isArray));
});

Then('the required actions are listed, updated and reordered, and their settings are described', async function (this: ScenarioContext) {
  const { requiredActions } = adapterOf(this);
  assert.ok((await requiredActions.listProviders()).length > 0);
  const alias = 'UPDATE_PASSWORD';
  const one = await requiredActions.getProvider(alias);
  assert.equal(one.alias, alias);
  assert.ok(one.providerId);
  await requiredActions.updateProvider(alias, { enabled: true, defaultAction: false });
  await requiredActions.raiseProviderPriority(alias);
  await requiredActions.lowerProviderPriority(alias);
  assert.ok(Array.isArray(await requiredActions.listUnregisteredProviders()));
  const error = await captureError(() => requiredActions.getProviderConfigDescription(alias));
  if (error !== undefined) assert.match((error as Error).constructor.name, /^Keycloak/);
});

When(
  'I manage the realm role {string} and the client role {string} of client {string} by name',
  async function (this: ScenarioContext, role: string, clientRole: string, client: string) {
    const { roles } = adapterOf(this);
    for (const name of [role, `${role}-child`]) {
      await roles.createRealm({ name });
      this.onCleanup(ignoringErrors(() => roles.deleteRealm(name)));
    }
    await roles.createClient(client, { name: clientRole });
    await roles.updateRealm(role, { name: role, description: 'updated' });
    await roles.updateClient(client, clientRole, { name: clientRole, description: 'client updated' });
    this.store('kc.byName', client);
  },
);

Then(
  'the roles {string} and {string} are listed with composites, users and groups',
  async function (this: ScenarioContext, role: string, clientRole: string) {
    const { roles, roleComposites } = adapterOf(this);
    const client = this.require<string>('kc.byName');
    assert.ok(names(await roles.listRealmFiltered({ search: role })).includes(role));
    assert.ok(names(await roles.listClient(client)).includes(clientRole));
    assert.equal((await roles.getClient(client, clientRole)).description, 'client updated');
    const childName = `${role}-child`;
    const child = await roles.getRealm(childName);
    await roleComposites.addToRealmRole(role, [child]);
    await roleComposites.addToClientRole(client, clientRole, [child]);
    for (const composites of [
      await roleComposites.listOfRealmRole(role),
      await roleComposites.listRealmRolesOfRealmRole(role),
      await roleComposites.listOfClientRole(client, clientRole),
      await roleComposites.listRealmRolesOfClientRole(client, clientRole),
    ]) {
      assert.ok(names(composites).includes(childName));
    }
    assert.deepEqual(await roleComposites.listClientRolesOfRealmRole(role, client), []);
    assert.deepEqual(await roleComposites.listClientRolesOfClientRole(client, clientRole, client), []);
    assert.ok(Array.isArray(await roles.listUsersWithRealmRole(role)));
    assert.ok(Array.isArray(await roles.listGroupsWithRealmRole(role)));
    assert.ok(Array.isArray(await roles.listUsersWithClientRole(client, clientRole)));
    assert.ok(Array.isArray(await roles.listGroupsWithClientRole(client, clientRole)));
    await expectValueOrDisabled(() => roles.getRealmManagementPermissions(role));
    await expectValueOrDisabled(() => roles.getClientManagementPermissions(client, clientRole));
    await roleComposites.removeFromRealmRole(role, [child]);
    await roleComposites.removeFromClientRole(client, clientRole, [child]);
    assert.deepEqual(await roleComposites.listOfRealmRole(role), []);
    await roles.deleteClient(client, clientRole);
    assert.ok(!names(await roles.listClient(client)).includes(clientRole));
  },
);
