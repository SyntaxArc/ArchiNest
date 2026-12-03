import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { adapterOf, currentUserId, expectFailure } from './keycloak_adapter_steps.js';
import type { ScenarioContext } from '../scenario_context.js';

Then('the realm should publish an active RS256 signing key', async function (this: ScenarioContext) {
  const keys = await adapterOf(this).realms.listKeys();
  assert.ok(keys.some((key) => key.algorithm === 'RS256' && key.status === 'ACTIVE'));
});

When('I fail to log in as {string} with the password {string}', async function (this: ScenarioContext, username: string, password: string) {
  await expectFailure(() => adapterOf(this).oidc.getToken(username, password), 'KeycloakInvalidCredentialsError');
});

Then('the brute force status of the user should report at least {int} failure', async function (this: ScenarioContext, count: number) {
  assert.ok((await adapterOf(this).attackDetection.getStatus(currentUserId(this))).numFailures >= count);
});

When('I clear the brute force status of the user', async function (this: ScenarioContext) {
  await adapterOf(this).attackDetection.clear(currentUserId(this));
});

Then('the brute force status of the user should report {int} failures', async function (this: ScenarioContext, count: number) {
  assert.equal((await adapterOf(this).attackDetection.getStatus(currentUserId(this))).numFailures, count);
});
