import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { oidcAudienceMapper } from '@archinest/core';
import { KeycloakAdapter } from '@archinest/keycloak';
import type { KeycloakPort } from '@archinest/keycloak';
import { KeycloakTestContainer } from '../test_containers.js';
import { captureError } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';
import { configOf, ignoringErrors } from './keycloak_adapter_steps.js';
import { realmAdapter, realmAdministratorOf } from './keycloak_realms_extra_steps.js';

const PASSWORD = 'pass123';

interface Chain {
  realmA: string;
  clientA: string;
  secretA: string;
  brokerSecret: string;
  username: string;
  userA: string;
  publicKey: string;
  keyId: string;
  realmB?: string;
  clientB?: string;
  secretB?: string;
  userB?: string;
}

function chainOf(world: ScenarioContext): Chain {
  return world.require<Chain>('kc.chain');
}

async function confidentialClient(
  admin: KeycloakPort,
  clientId: string,
  extra: Record<string, unknown> = {},
): Promise<{ id: string; secret: string }> {
  const id = await admin.clients.create({
    clientId,
    publicClient: false,
    serviceAccountsEnabled: false,
    directAccessGrantsEnabled: true,
    ...extra,
  });
  return { id, secret: await admin.clients.getSecret(id) };
}

async function setAttributes(admin: KeycloakPort, id: string, attributes: Record<string, string>): Promise<void> {
  const current = await admin.clients.get(id);
  const merged = { ...(current['attributes'] as Record<string, string> | undefined), ...attributes };
  await admin.clients.update(id, { clientId: current.clientId, attributes: merged });
}

function clientAdapter(world: ScenarioContext, realm: string, client: string, secret: string): KeycloakAdapter {
  const adapter = new KeycloakAdapter(configOf(world, { REALM_NAME: realm, CLIENT_ID: client, CLIENT_SECRET_KEY: secret }));
  world.onCleanup(() => adapter.onModuleDestroy());
  return adapter;
}

When(
  'I set up domain A {string} with client {string}, user {string} and domain B {string} as an audience',
  async function (this: ScenarioContext, realmA: string, clientA: string, username: string, realmB: string) {
    const { realms } = realmAdministratorOf(this);
    for (const realm of [realmA, realmB]) {
      await realms.create({ realm });
      this.onCleanup(async () => {
        await captureError(() => realms.delete(realm));
      });
    }
    const admin = realmAdapter(this, 'container', realmA);
    const issuerB = KeycloakTestContainer.issuerOf(realmB);
    const broker = await confidentialClient(admin, issuerB, { redirectUris: [`/realms/${realmB}/broker/${realmA}/endpoint/*`] });
    const client = await confidentialClient(admin, clientA, { standardFlowEnabled: true });
    await setAttributes(admin, client.id, { 'standard.token.exchange.enabled': 'true' });
    const scopeId = await admin.clientScopes.create({
      name: 'access-domainb',
      protocol: 'openid-connect',
      attributes: { 'include.in.token.scope': 'false' },
    });
    await admin.protocolMappers.addWithConfig('client-scope', scopeId, 'audience-domainb', oidcAudienceMapper, {
      includedClientAudience: issuerB,
    });
    await admin.clientScopes.addToClient(client.id, scopeId, 'optional');
    const userA = await admin.users.create({
      username,
      email: `${username}@a.test`,
      emailVerified: true,
      firstName: 'Chain',
      lastName: 'User',
      password: PASSWORD,
    });
    const key = (await admin.realms.listKeys(realmA)).find((item) => item.algorithm === 'RS256' && item.use === 'SIG');
    const publicKey = key?.['publicKey'];
    assert.ok(key !== undefined && typeof publicKey === 'string', 'domain A has no RS256 signing key');
    this.store('kc.chain', {
      realmA,
      clientA,
      secretA: client.secret,
      brokerSecret: broker.secret,
      username,
      userA,
      publicKey,
      keyId: key.kid,
    } satisfies Chain);
  },
);

When(
  'I set up domain B {string} with client {string} trusting domain A through the identity provider {string}',
  async function (this: ScenarioContext, realmB: string, clientB: string, alias: string) {
    const chain = chainOf(this);
    const admin = realmAdapter(this, 'container', realmB);
    const issuerA = KeycloakTestContainer.issuerOf(chain.realmA);
    await admin.identityProviders.create({
      alias,
      providerId: 'oidc',
      enabled: true,
      config: {
        issuer: issuerA,
        clientId: KeycloakTestContainer.issuerOf(realmB),
        clientSecret: chain.brokerSecret,
        authorizationUrl: `${issuerA}/protocol/openid-connect/auth`,
        tokenUrl: `${issuerA}/protocol/openid-connect/token`,
        validateSignature: 'true',
        useJwksUrl: 'false',
        publicKeySignatureVerifier: chain.publicKey,
        publicKeySignatureVerifierKeyId: chain.keyId,
        jwtAuthorizationGrantEnabled: 'true',
        jwtAuthorizationGrantAssertionSignatureAlg: 'RS256',
      },
    });
    this.onCleanup(ignoringErrors(() => admin.identityProviders.delete(alias)));
    const client = await confidentialClient(admin, clientB);
    await setAttributes(admin, client.id, {
      'oauth2.jwt.authorization.grant.enabled': 'true',
      'oauth2.jwt.authorization.grant.idp': alias,
    });
    const userB = await admin.users.create({ username: `${chain.username}-b`, email: `${chain.username}@b.test` });
    await admin.users.addFederatedIdentity(userB, alias, { userId: chain.userA, userName: chain.username });
    this.store('kc.chain', { ...chain, realmB, clientB, secretB: client.secret, userB } satisfies Chain);
  },
);

Then('a token from domain A is exchanged for a JWT assertion and redeemed in domain B', async function (this: ScenarioContext) {
  const chain = chainOf(this);
  const { realmB = '', clientB = '', secretB = '', userB } = chain;
  const issuerB = KeycloakTestContainer.issuerOf(realmB);
  const domainA = clientAdapter(this, chain.realmA, chain.clientA, chain.secretA).oidc;
  const issued = await domainA.getToken(chain.username, PASSWORD);
  const exchanged = await domainA.exchangeToken(issued.accessToken, { audience: issuerB, scope: 'access-domainb' });
  assert.notEqual(exchanged.accessToken, issued.accessToken);
  const audience = [(await domainA.getTokenInfo(exchanged.accessToken))['aud']].flat();
  assert.ok(audience.includes(issuerB), JSON.stringify(audience));
  const domainB = clientAdapter(this, realmB, clientB, secretB).oidc;
  const redeemed = await domainB.jwtBearerGrant(exchanged.accessToken, 'profile');
  assert.ok(redeemed.accessToken);
  assert.equal(redeemed.refreshToken, undefined);
  const claims = await domainB.getTokenInfo(redeemed.accessToken);
  assert.equal(claims['iss'], issuerB);
  assert.equal(claims['sub'], userB);
});
