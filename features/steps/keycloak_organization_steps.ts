import assert from 'node:assert/strict';
import { Then } from '@cucumber/cucumber';
import { adapterOf, currentTokens } from './keycloak_adapter_steps.js';
import type { ScenarioContext } from '../scenario_context.js';

Then('the adapter should expose no organizations resource', function (this: ScenarioContext) {
  assert.equal('organizations' in adapterOf(this), false);
});

Then('the access token should carry no organization claim', async function (this: ScenarioContext) {
  const user = await adapterOf(this).oidc.verifyToken(currentTokens(this).accessToken);
  assert.equal('organization' in user.claims, false);
});
