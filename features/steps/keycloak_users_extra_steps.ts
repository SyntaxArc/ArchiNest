import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { adapterOf, currentUserId, expectFailure } from './keycloak_adapter_steps.js';
import type { ScenarioContext } from '../scenario_context.js';

Then('the total user count should include the user', async function (this: ScenarioContext) {
  assert.ok((await adapterOf(this).users.count()) >= 1);
});

When('I delete the password credential of the user', async function (this: ScenarioContext) {
  const adapter = adapterOf(this);
  const credentials = await adapter.users.listCredentials(currentUserId(this));
  const password = credentials.find((credential) => credential.type === 'password');
  assert.ok(password !== undefined);
  await adapter.users.deleteCredential(currentUserId(this), password.id);
});

Then('the user should have no password credential', async function (this: ScenarioContext) {
  const credentials = await adapterOf(this).users.listCredentials(currentUserId(this));
  assert.ok(!credentials.some((credential) => credential.type === 'password'));
});

Then('deleting the user {string} should fail with {word}', async function (this: ScenarioContext, id: string, name: string) {
  await expectFailure(() => adapterOf(this).users.delete(id), name);
});
