import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { AuthenticatedUser } from '@archinest/keycloak';
import type { TokenClaims } from '@archinest/keycloak';
import { captureError } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

Given('the token claims:', function (this: ScenarioContext, claims: string) {
  this.store('claims.input', JSON.parse(claims) as TokenClaims);
});

When('the claims are mapped to an authenticated user', async function (this: ScenarioContext) {
  const claims = this.require<TokenClaims>('claims.input');
  this.store('error', await captureError(() => this.store('kc.user', AuthenticatedUser.fromClaims(claims))));
});

Then('the authenticated user outcome should be {string}', function (this: ScenarioContext, outcome: string) {
  const error = this.get('error');
  if (error !== undefined) {
    assert.equal(error instanceof Error ? error.constructor.name : 'unknown', outcome);
    return;
  }
  const user = this.require<AuthenticatedUser>('kc.user');
  const summary = ['user', user.username ?? '-', user.realmRoles.join(','), user.scopes.join(',')].join(':');
  assert.equal(summary, outcome);
});
