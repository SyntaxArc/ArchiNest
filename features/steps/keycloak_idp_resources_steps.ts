import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { captureError } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';
import { adapterOf, currentUserId, ignoringErrors } from './keycloak_adapter_steps.js';

const MAPPER_TYPE = 'oidc-hardcoded-role-idp-mapper';

async function tolerate(action: () => Promise<unknown>): Promise<void> {
  const error = await captureError(action);
  if (error !== undefined) assert.match((error as Error).constructor.name, /^Keycloak/);
}

Then('the realm keys and the client registration policy providers are listed', async function (this: ScenarioContext) {
  const { realms, clientRegistrationPolicy } = adapterOf(this);
  const keys = await realms.getKeys();
  assert.ok(keys.keys.length > 0 && keys.keys.every((key) => key.kid !== undefined));
  assert.ok(Object.keys(keys.active).length > 0);
  const providers = await clientRegistrationPolicy.listProviders();
  assert.ok(providers.length > 0 && providers.every((provider) => provider.id !== undefined));
});

Then('the brute force status of user {string} is read and cleared', async function (this: ScenarioContext, _username: string) {
  const { attackDetection } = adapterOf(this);
  assert.equal((await attackDetection.getStatus(currentUserId(this))).disabled, false);
  await attackDetection.clear(currentUserId(this));
  await attackDetection.clearAll();
});

Then('a client initial access token is created, listed and deleted', async function (this: ScenarioContext) {
  const { clientInitialAccess } = adapterOf(this);
  const created = await clientInitialAccess.create({ expiration: 300, count: 2 });
  assert.ok(created.token && created.id);
  assert.equal(created.count, 2);
  const listed = await clientInitialAccess.list();
  assert.ok(listed.some((entry) => entry.id === created.id));
  assert.ok(listed.every((entry) => entry.token === undefined));
  await clientInitialAccess.delete(created.id);
  assert.ok(!(await clientInitialAccess.list()).some((entry) => entry.id === created.id));
});

Then('the client {string} generates and downloads a certificate', async function (this: ScenarioContext, client: string) {
  const { clients, clientCertificates } = adapterOf(this);
  const id = (await clients.getByClientId(client)).id;
  const generated = await clientCertificates.generate(id, 'jwt.credential');
  assert.ok(generated.certificate && generated.privateKey);
  assert.equal((await clientCertificates.get(id, 'jwt.credential')).certificate, generated.certificate);
  const config = { keyAlias: 'client', keyPassword: 'changeit', storePassword: 'changeit', format: 'PKCS12' };
  assert.ok((await clientCertificates.download(id, 'jwt.credential', config)).length > 0);
  assert.ok((await clientCertificates.generateAndDownload(id, 'jwt.credential', config)).length > 0);
});

When('I create the identity provider {string} with a mapper {string}', async function (this: ScenarioContext, alias: string, mapper: string) {
  const { identityProviders } = adapterOf(this);
  const id = await identityProviders.create({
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
  this.onCleanup(ignoringErrors(() => identityProviders.delete(alias)));
  const mapperId = await identityProviders.createMapper(alias, {
    name: mapper,
    identityProviderAlias: alias,
    identityProviderMapper: MAPPER_TYPE,
    config: { syncMode: 'INHERIT', role: 'offline_access' },
  });
  this.store('kc.idp', { id, mapperId });
});

Then(
  'the identity provider {string} and its mapper {string} are listed, read, updated and deleted',
  async function (this: ScenarioContext, alias: string, mapper: string) {
    const { identityProviders } = adapterOf(this);
    const { id, mapperId } = this.require<{ id: string; mapperId: string }>('kc.idp');
    assert.ok(id);
    assert.ok((await identityProviders.list()).some((provider) => provider.alias === alias));
    const fetched = await identityProviders.get(alias);
    assert.equal(fetched.providerId, 'oidc');
    await identityProviders.update(alias, {
      alias,
      providerId: 'oidc',
      displayName: 'Updated',
      ...(fetched.config === undefined ? {} : { config: fetched.config }),
    });
    assert.equal((await identityProviders.get(alias)).displayName, 'Updated');
    assert.ok(MAPPER_TYPE in (await identityProviders.listMapperTypes(alias)));
    assert.ok((await identityProviders.listMappers(alias)).some((item) => item.name === mapper));
    const one = await identityProviders.getMapper(alias, mapperId);
    await identityProviders.updateMapper(alias, mapperId, {
      id: mapperId,
      name: mapper,
      identityProviderAlias: alias,
      identityProviderMapper: one.identityProviderMapper ?? MAPPER_TYPE,
      config: { syncMode: 'FORCE', role: 'offline_access' },
    });
    assert.equal((await identityProviders.getMapper(alias, mapperId)).config?.['syncMode'], 'FORCE');
    assert.ok(await identityProviders.getProviderFactory('oidc'));
    await tolerate(() => identityProviders.export(alias));
    await tolerate(() => identityProviders.reloadKeys(alias));
    await tolerate(() => identityProviders.getManagementPermissions(alias));
    await tolerate(() => identityProviders.importConfig({ fromUrl: 'http://localhost:1/x', providerId: 'oidc' }));
    await identityProviders.deleteMapper(alias, mapperId);
    await identityProviders.delete(alias);
    assert.ok(!(await identityProviders.list()).some((provider) => provider.alias === alias));
  },
);
