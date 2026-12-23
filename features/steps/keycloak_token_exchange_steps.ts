import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import type { TokenSet } from '@archinest/keycloak';
import { adapterOf, currentTokens, expectFailure } from './keycloak_adapter_steps.js';
import { captureError } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';

When('I exchange the token for the audience {string}', async function (this: ScenarioContext, audience: string) {
  this.store('kc.exchanged', await adapterOf(this).oidc.exchangeToken(currentTokens(this).accessToken, { audience }));
});

Then('the exchanged token should be issued for the audience {string}', async function (this: ScenarioContext, audience: string) {
  const exchanged = this.require<TokenSet>('kc.exchanged');
  const claims = (await adapterOf(this).oidc.verifyToken(exchanged.accessToken)).claims;
  assert.ok([claims['aud']].flat().includes(audience));
  assert.equal(exchanged.issuedTokenType, 'urn:ietf:params:oauth:token-type:access_token');
});

Then('exchanging the authorization code {string} for tokens should fail with {word}', async function (this: ScenarioContext, code: string, name: string) {
  await expectFailure(() => adapterOf(this).oidc.getTokenFromCode(code, 'http://localhost/callback'), name);
});

When('I request a client credentials token with the scope {string}', async function (this: ScenarioContext, scope: string) {
  this.store('kc.tokens', await adapterOf(this).oidc.getClientCredentialsToken({ scope }));
});

Then('the client credentials response should list the scope {string}', function (this: ScenarioContext, scope: string) {
  assert.ok((currentTokens(this).scope ?? '').split(' ').includes(scope));
});

Then('revoking the access token of the client succeeds', async function (this: ScenarioContext) {
  assert.equal(await captureError(() => adapterOf(this).oidc.revokeToken(currentTokens(this).accessToken)), undefined);
});
