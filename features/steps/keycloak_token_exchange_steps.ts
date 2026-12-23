import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Then, When } from '@cucumber/cucumber';
import { SignJWT, exportSPKI, generateKeyPair } from 'jose';
import type { ScenarioContext } from '../scenario_context.js';
import { adapterOf, currentUserId, ignoringErrors, keycloakConfig } from './keycloak_adapter_steps.js';

const EXTERNAL_ISSUER = 'https://external-idp.example.com';
const ID_TOKEN_TYPE = 'urn:ietf:params:oauth:token-type:id_token';
const ACCESS_TOKEN_TYPE = 'urn:ietf:params:oauth:token-type:access_token';

interface ExternalIssuer {
  key: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
  issuer: string;
  subject: string;
}

async function setAttributes(world: ScenarioContext, client: string, attributes: Record<string, string>): Promise<void> {
  const { clients } = adapterOf(world);
  const current = await clients.getByClientId(client);
  const merged = { ...(current['attributes'] as Record<string, string> | undefined), ...attributes };
  await clients.update(current.id, { clientId: client, attributes: merged });
}

When('I enable standard token exchange on the client {string}', async function (this: ScenarioContext, client: string) {
  await setAttributes(this, client, { 'standard.token.exchange.enabled': 'true' });
});

Then(
  'the access token of {string} with password {string} is exchanged for another access token and an ID token',
  async function (this: ScenarioContext, username: string, password: string) {
    const { oidc } = adapterOf(this);
    const { accessToken } = await oidc.getToken(username, password);
    const exchanged = await oidc.exchangeToken(accessToken);
    assert.notEqual(exchanged.accessToken, accessToken);
    assert.equal(exchanged.issuedTokenType, ACCESS_TOKEN_TYPE);
    const identity = await oidc.exchangeToken(accessToken, {
      requestedTokenType: ID_TOKEN_TYPE,
      audience: this.require<string>('kc.clientId'),
    });
    assert.equal(identity.issuedTokenType, ID_TOKEN_TYPE);
    assert.ok(identity.accessToken);
  },
);

When(
  'I trust an external issuer for the client {string} and link user {string} as {string}',
  async function (this: ScenarioContext, client: string, _username: string, external: string) {
    const { privateKey, publicKey } = await generateKeyPair('RS256');
    const alias = `jwt-idp-${randomUUID().slice(0, 6)}`;
    const issuer = `${EXTERNAL_ISSUER}/${alias}`;
    const pem = (await exportSPKI(publicKey)).split('\n').filter((line) => !line.includes('-----')).join('');
    const { identityProviders, users } = adapterOf(this);
    await identityProviders.create({
      alias,
      providerId: 'oidc',
      enabled: true,
      config: {
        issuer,
        clientId: 'external',
        clientSecret: 'secret',
        authorizationUrl: `${issuer}/auth`,
        tokenUrl: `${issuer}/token`,
        validateSignature: 'true',
        useJwksUrl: 'false',
        publicKeySignatureVerifier: pem,
        publicKeySignatureVerifierKeyId: 'external-key',
        jwtAuthorizationGrantEnabled: 'true',
        jwtAuthorizationGrantAssertionSignatureAlg: 'RS256',
      },
    });
    this.onCleanup(ignoringErrors(() => identityProviders.delete(alias)));
    await setAttributes(this, client, {
      'oauth2.jwt.authorization.grant.enabled': 'true',
      'oauth2.jwt.authorization.grant.idp': alias,
    });
    const subject = `ext-${external}`;
    await users.addFederatedIdentity(currentUserId(this), alias, { userId: subject, userName: external });
    this.store('kc.external', { key: privateKey, issuer, subject } satisfies ExternalIssuer);
  },
);

Then('a JWT signed by the external issuer is traded for an access token', async function (this: ScenarioContext) {
  const { key, issuer, subject } = this.require<ExternalIssuer>('kc.external');
  const audience = this.has('kc.mock') ? 'mock' : keycloakConfig().issuer;
  const assertion = await new SignJWT({})
    .setProtectedHeader({ alg: 'RS256', kid: 'external-key' })
    .setIssuer(issuer)
    .setSubject(subject)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime('2m')
    .setJti(randomUUID())
    .sign(key);
  const tokens = await adapterOf(this).oidc.jwtBearerGrant(assertion, 'openid');
  assert.ok(tokens.accessToken);
  assert.equal(tokens.refreshToken, undefined);
});
