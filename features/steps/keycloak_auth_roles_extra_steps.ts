import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { BaseError } from '@archinest/core';
import { adapterOf, csv, currentUserId, mockOf } from './keycloak_adapter_steps.js';
import type { ScenarioContext } from '../scenario_context.js';
import { captureError } from '../test_helpers.js';

When('I send the password reset email and the verify email', async function (this: ScenarioContext) {
  const { requiredActions } = adapterOf(this);
  await requiredActions.sendPasswordResetEmail(currentUserId(this));
  await requiredActions.sendVerifyEmail(currentUserId(this));
});

Then('the mock should have recorded the email kinds {string}', function (this: ScenarioContext, kinds: string) {
  assert.deepEqual(mockOf(this).sentEmails.map((email) => email.kind), kinds.split(','));
});

When('I set the required actions of the user to {string}', async function (this: ScenarioContext, actions: string) {
  await adapterOf(this).requiredActions.setForUser(currentUserId(this), csv(actions));
});

When('I add the required actions {string} to the user', async function (this: ScenarioContext, actions: string) {
  await adapterOf(this).requiredActions.addForUser(currentUserId(this), csv(actions));
});

When('I clear the required actions of the user', async function (this: ScenarioContext) {
  await adapterOf(this).requiredActions.setForUser(currentUserId(this), []);
});

Then('the user should have exactly the required actions {string}', async function (this: ScenarioContext, actions: string) {
  const user = await adapterOf(this).users.get(currentUserId(this));
  assert.deepEqual([...(user.requiredActions ?? [])].sort(), csv(actions).sort());
});

Then('the required action providers should include {string}', async function (this: ScenarioContext, alias: string) {
  assert.ok((await adapterOf(this).requiredActions.listProviders()).some((provider) => provider.alias === alias));
});

When('I update the required action provider {string} to enabled and not default', async function (this: ScenarioContext, alias: string) {
  await adapterOf(this).requiredActions.updateProvider(alias, { enabled: true, defaultAction: false });
});

Then('sending a password reset email should fail with a server side error', async function (this: ScenarioContext) {
  const error = await captureError(() => adapterOf(this).requiredActions.sendPasswordResetEmail(currentUserId(this)));
  assert.ok(error instanceof BaseError);
  assert.ok(error.httpStatus >= 400);
});

Then('sending a verify email should fail with a server side error', async function (this: ScenarioContext) {
  const error = await captureError(() => adapterOf(this).requiredActions.sendVerifyEmail(currentUserId(this)));
  assert.ok(error instanceof BaseError);
  assert.ok(error.httpStatus >= 400);
});
