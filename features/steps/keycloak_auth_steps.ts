import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { KeycloakModule } from '@archinest/keycloak';
import type { TokenSet } from '@archinest/keycloak';
import { CookieTokenExtractor, httpGet, startGuardedApp } from '../test_servers.js';
import type { HttpReply } from '../test_servers.js';
import { adapterOf, configOf, currentTokens, mockOf, newAdapter } from './keycloak_adapter_steps.js';
import type { KeycloakOverrides } from './keycloak_adapter_steps.js';
import type { ScenarioContext } from '../scenario_context.js';
import { captureError, sleep } from '../test_helpers.js';

Given('a Nest application protected by the Keycloak mock guards', async function (this: ScenarioContext) {
  await startGuardedApp(this, KeycloakModule.forTesting({ mock: mockOf(this), registerGuards: true }));
});

async function start(world: ScenarioContext, overrides: KeycloakOverrides = {}, global = true): Promise<void> {
  await startGuardedApp(world, KeycloakModule.forRoot({ config: configOf(world, overrides), registerGuards: global }));
}

function reply(world: ScenarioContext): HttpReply {
  return world.require<HttpReply>('guards.reply');
}

async function call(world: ScenarioContext, path: string, headers: Record<string, string>): Promise<void> {
  world.store('guards.reply', await httpGet(world.require<string>('guards.url'), path, headers));
}

Given('a Nest application protected by the Keycloak guards', async function (this: ScenarioContext) {
  await start(this);
});

Given('a Nest application whose guards are not registered globally', async function (this: ScenarioContext) {
  await start(this, {}, false);
});

Given('a Nest application expecting the audience {string}', async function (this: ScenarioContext, audience: string) {
  await start(this, { TOKEN_VALIDATION: { EXPECTED_AUDIENCE: audience } });
});

Given('a Nest application without remote token validation', async function (this: ScenarioContext) {
  await start(this, { TOKEN_VALIDATION: { IS_REMOTE_ENABLED: false } });
});

Given('a Nest application using a custom token extractor', async function (this: ScenarioContext) {
  await startGuardedApp(
    this,
    KeycloakModule.forRoot({ config: configOf(this), registerGuards: true, tokenExtractor: CookieTokenExtractor }),
  );
});

Given('the realm access token lifespan is {int} second', async function (this: ScenarioContext, seconds: number) {
  const adapter = adapterOf(this);
  const original = (await adapter.realms.get()).accessTokenLifespan ?? 300;
  this.onCleanup(() => adapter.realms.update({ accessTokenLifespan: original }));
  await adapter.realms.update({ accessTokenLifespan: seconds });
});

When('I call GET {string} with the access token', async function (this: ScenarioContext, path: string) {
  await call(this, path, { authorization: `Bearer ${currentTokens(this).accessToken}` });
});

When('I call GET {string} without a token', async function (this: ScenarioContext, path: string) {
  await call(this, path, {});
});

When('I call GET {string} with the token {string}', async function (this: ScenarioContext, path: string, token: string) {
  await call(this, path, { authorization: `Bearer ${token}` });
});

When('I call GET {string} with the authorization header {string}', async function (this: ScenarioContext, path: string, value: string) {
  await call(this, path, { authorization: value });
});

When('I call GET {string} with the access token in the header {string}', async function (this: ScenarioContext, path: string, header: string) {
  await call(this, path, { [header]: currentTokens(this).accessToken });
});

Then('the response status should be {int}', function (this: ScenarioContext, status: number) {
  assert.equal(reply(this).status, status, JSON.stringify(reply(this).body));
});

Then('the response field {string} should be {string}', function (this: ScenarioContext, field: string, value: string) {
  assert.equal(reply(this).body?.[field], value);
});

Then('the response field {string} should equal the subject of the token', async function (this: ScenarioContext, field: string) {
  const user = await adapterOf(this).oidc.verifyToken(currentTokens(this).accessToken);
  assert.equal(reply(this).body?.[field], user.sub);
});

function missing(world: ScenarioContext, key: string): unknown {
  const details = reply(world).body?.['details'] as { missing?: Record<string, unknown> } | undefined;
  return details?.missing?.[key];
}

Then('the missing any of roles should be {string}', function (this: ScenarioContext, roles: string) {
  assert.deepEqual(missing(this, 'anyOfRoles'), roles.split(','));
});

Then('the missing all of roles should be {string}', function (this: ScenarioContext, roles: string) {
  assert.deepEqual(missing(this, 'allOfRoles'), roles.split(','));
});

Then('the missing scopes should be {string}', function (this: ScenarioContext, scopes: string) {
  assert.deepEqual(missing(this, 'scopes'), scopes.split(','));
});

Given('a Keycloak adapter that caches remote lookups for {int} seconds', function (this: ScenarioContext, seconds: number) {
  this.store('kc.adapter', newAdapter(this, { REMOTE_CACHE_TTL_SECONDS: seconds }));
});

Given('a Keycloak adapter that caches remote lookups for {int} seconds via {word}', function (this: ScenarioContext, seconds: number, via: string) {
  this.store('kc.via', via);
  this.store('kc.adapter', newAdapter(this, { REMOTE_CACHE_TTL_SECONDS: seconds }));
});

Given('I keep the token as the first token', function (this: ScenarioContext) {
  this.store('kc.firstTokens', currentTokens(this));
});

When('I verify the token remotely', async function (this: ScenarioContext) {
  const error = await captureError(() => adapterOf(this).oidc.verifyToken(currentTokens(this).accessToken, { remote: true }));
  this.store('error', error);
});

When('I verify the first token remotely', async function (this: ScenarioContext) {
  const tokens = this.require<TokenSet>('kc.firstTokens');
  const error = await captureError(() => adapterOf(this).oidc.verifyToken(tokens.accessToken, { remote: true }));
  this.store('error', error);
});

When('the cached lookups have expired', async function () {
  await sleep(1500);
});

Then('the remote verification should have succeeded', function (this: ScenarioContext) {
  assert.equal(this.get('error'), undefined);
});

Then('the first token should still pass the remote verification', async function (this: ScenarioContext) {
  const tokens = this.require<TokenSet>('kc.firstTokens');
  await adapterOf(this).oidc.verifyToken(tokens.accessToken, { remote: true });
});
