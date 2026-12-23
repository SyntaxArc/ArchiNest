import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { PROTOCOL_MAPPER_CONFIGS } from '@archinest/core';
import type { ScenarioContext } from '../scenario_context.js';
import { adapterOf, ignoringErrors } from './keycloak_adapter_steps.js';
import { clientUuid } from './keycloak_authz_steps.js';
import { expectValueOrDisabled } from './keycloak_disabled_feature.js';

function names(items: { name?: string }[]): (string | undefined)[] {
  return items.map((item) => item.name);
}

Then(
  'the resource {string} and scope {string} of client {string} are found, filtered, searched and described',
  async function (this: ScenarioContext, resource: string, scope: string, client: string) {
    const id = await clientUuid(this, client);
    const { authzResources, authzScopes } = adapterOf(this);
    assert.deepEqual(names(await authzResources.listFiltered(id, { name: resource })), [resource]);
    const found = await authzResources.search(id, resource);
    assert.equal(found.name, resource);
    const resourceId = found._id ?? '';
    assert.equal(typeof (await authzResources.getAttributes(id, resourceId)), 'object');
    assert.ok(names(await authzResources.listPermissions(id, resourceId)).includes(`${resource}-${scope}`));
    assert.ok(names(await authzResources.listScopes(id, resourceId)).includes(scope));
    const scopeId = (await authzScopes.search(id, scope)).id ?? '';
    assert.ok(names(await authzScopes.listFiltered(id, { name: scope })).includes(scope));
    assert.equal((await authzScopes.get(id, scopeId)).name, scope);
    await authzScopes.update(id, scopeId, { name: scope, displayName: 'Reading' });
    assert.equal((await authzScopes.get(id, scopeId)).displayName, 'Reading');
    assert.ok(names(await authzScopes.listPermissions(id, scopeId)).includes(`${resource}-${scope}`));
    assert.ok(names(await authzScopes.listResources(id, scopeId)).includes(resource));
    const extra = await authzScopes.create(id, { name: 'disposable' });
    await authzScopes.delete(id, extra.id ?? '');
    assert.ok(!names(await authzScopes.list(id)).includes('disposable'));
    this.store('kc.authz.extra', { id, resource });
  },
);

Then(
  'the policies and permissions of client {string} are found, searched, listed by provider and evaluated for user {string}',
  async function (this: ScenarioContext, _client: string, _username: string) {
    const { id, resource } = this.require<{ id: string; resource: string }>('kc.authz.extra');
    const { authzPolicies, authzPermissions, authorization } = adapterOf(this);
    const policyName = `${resource}-offline_access-policy`;
    assert.deepEqual(names(await authzPolicies.listFiltered(id, { name: policyName })), [policyName]);
    assert.equal((await authzPolicies.search(id, policyName)).name, policyName);
    const permission = (await authzPermissions.list(id)).find((item) => item.name?.endsWith('-read'))?.name ?? '';
    assert.equal((await authzPermissions.search(id, permission)).name, permission);
    assert.ok(names(await authzPermissions.listFiltered(id, { name: permission })).includes(permission));
    for (const providers of [await authzPolicies.listProviders(id), await authzPermissions.listProviders(id)]) {
      assert.ok(providers.length > 0 && providers.every((provider) => provider.type !== undefined));
    }
    const request = { userId: this.require<string>('kc.userId'), clientId: id, entitlements: false };
    assert.ok((await authorization.evaluatePolicies(id, request)).results?.length);
    assert.ok((await authorization.evaluatePermissions(id, request)).results?.length);
    const { decisionStrategy } = await authorization.getSettings(id);
    await authorization.updateSettings(id, {
      policyEnforcementMode: 'PERMISSIVE',
      allowRemoteResourceManagement: true,
      ...(decisionStrategy === undefined ? {} : { decisionStrategy }),
    });
    assert.equal((await authorization.getSettings(id)).policyEnforcementMode, 'PERMISSIVE');
  },
);

Then(
  'the client scope {string} lists, bulk-adds and reads protocol mappers by id and protocol, and the group {string} and a component report their settings',
  async function (this: ScenarioContext, scope: string, group: string) {
    const { clientScopes, protocolMappers, groups, components } = adapterOf(this);
    const scopeId = await clientScopes.create({ name: scope, protocol: 'openid-connect' });
    this.onCleanup(ignoringErrors(() => clientScopes.delete(scopeId)));
    const mappers = [
      PROTOCOL_MAPPER_CONFIGS.get('oidc-allowed-origins-mapper')?.toMapper('origins', {}),
      PROTOCOL_MAPPER_CONFIGS.get('oidc-sub-mapper')?.toMapper('subject', {}),
    ].flatMap((mapper) => mapper ?? []);
    assert.equal(mappers.length, 2);
    await protocolMappers.addMany('client-scope', scopeId, mappers);
    const listed = await protocolMappers.listByProtocol('client-scope', scopeId, 'openid-connect');
    assert.ok(['origins', 'subject'].every((name) => names(listed).includes(name)));
    const mapperId = listed.find((mapper) => mapper.name === 'origins')?.id ?? '';
    const one = await protocolMappers.get('client-scope', scopeId, mapperId);
    assert.equal(one.protocolMapper, 'oidc-allowed-origins-mapper');
    const groupId = await groups.create(group);
    this.onCleanup(ignoringErrors(() => groups.delete(groupId)));
    await expectValueOrDisabled(() => groups.getManagementPermissions(groupId));
    const all = await components.list();
    assert.ok(all.length > 0);
    const [first] = all;
    await ignoringErrors(() => components.getSubTypes(first?.id ?? '', 'org.keycloak.keys.KeyProvider'))();
  },
);

When('I get all components', async function (this: ScenarioContext) {
  this.store('kc.components', await adapterOf(this).components.list());
});

Then('the components request should succeed', function (this: ScenarioContext) {
  assert.ok(this.require<unknown[]>('kc.components').length > 0);
});
