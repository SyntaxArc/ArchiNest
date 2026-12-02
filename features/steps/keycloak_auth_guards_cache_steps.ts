import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import type { TokenSet } from '@archinest/keycloak';
import { adapterOf, currentTokens, newAdapter } from '../keycloak_support.js';
import { captureError, sleep } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';

Given('a Keycloak adapter that caches remote lookups for {int} seconds', function (this: ScenarioContext, seconds: number) {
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
