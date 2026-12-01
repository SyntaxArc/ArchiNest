import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { AuthConfigSection, InvalidPasswordError, PasswordUtils } from '@archinest/core';
import { captureError } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

function authConfig(world: ScenarioContext): AuthConfigSection {
  if (!world.has('auth-config')) {
    const config = new AuthConfigSection();
    config.PASSWORD_HASH_COST = 1024;
    world.store('auth-config', config);
  }
  return world.require<AuthConfigSection>('auth-config');
}

function utils(world: ScenarioContext): PasswordUtils {
  return new PasswordUtils(authConfig(world));
}

Given('a password {string}', function (this: ScenarioContext, password: string) {
  this.store('password', password);
});

Given('a stored hash {string}', function (this: ScenarioContext, hash: string) {
  this.store('hash', hash);
});

Given('a password history containing {string}', async function (this: ScenarioContext, previous: string) {
  this.store('history', [await utils(this).hashPassword(previous)]);
});

Given('the password history size is {int}', function (this: ScenarioContext, size: number) {
  authConfig(this).PASSWORD_HISTORY_COUNT = size;
});

When('the password is hashed', async function (this: ScenarioContext) {
  this.store('hash', await utils(this).hashPassword(this.require<string>('password')));
});

When('the password is verified', async function (this: ScenarioContext) {
  this.store('verified', await utils(this).verifyPassword(this.require<string>('password'), this.require<string>('hash')));
});

When('a different password {string} is verified', async function (this: ScenarioContext, other: string) {
  this.store('verified', await utils(this).verifyPassword(other, this.require<string>('hash')));
});

When('the password is verified with the cost setting changed to {int}', async function (this: ScenarioContext, cost: number) {
  authConfig(this).PASSWORD_HASH_COST = cost;
  this.store('verified', await utils(this).verifyPassword(this.require<string>('password'), this.require<string>('hash')));
});

When('the password is validated', async function (this: ScenarioContext) {
  this.store('error', await captureError(() => utils(this).validatePassword(this.require<string>('password'))));
});

When('a secure password is generated', function (this: ScenarioContext) {
  this.store('password', utils(this).generatePassword());
});

When('a user attempts to reuse {string} as a new password', async function (this: ScenarioContext, candidate: string) {
  this.store('error', await captureError(() => utils(this).validatePasswordHistory(candidate, this.require<string[]>('history'))));
});

When('an authentication configuration is built with a password history size of {int}', function (this: ScenarioContext, size: number) {
  const config = new AuthConfigSection();
  config.PASSWORD_HISTORY_COUNT = size;
  this.store('config-issues', config.validate());
});

Then('a hashed password should be returned', function (this: ScenarioContext) {
  const hash = this.require<string>('hash');
  assert.notEqual(hash, this.require<string>('password'));
  assert.ok(hash.length > 0);
});

Then('the verification should succeed', function (this: ScenarioContext) {
  assert.equal(this.require<boolean>('verified'), true);
});

Then('the verification should fail', function (this: ScenarioContext) {
  assert.equal(this.require<boolean>('verified'), false);
});

Then('the password validation should succeed', function (this: ScenarioContext) {
  assert.equal(this.get('error'), undefined);
});

Then('the password validation should fail', function (this: ScenarioContext) {
  assert.ok(this.get('error') instanceof InvalidPasswordError);
});

Then('the password validation should fail with an error message', function (this: ScenarioContext) {
  const error = this.get<InvalidPasswordError>('error');
  assert.ok(error instanceof InvalidPasswordError);
  assert.ok(error.message.length > 0);
});

Then('the generated password should meet security requirements', function (this: ScenarioContext) {
  assert.deepEqual(utils(this).unmetRequirements(this.require<string>('password')), []);
});

Then('the stored hash uses the {string} scheme with the configured cost', function (this: ScenarioContext, scheme: string) {
  const [name, cost] = this.require<string>('hash').split('$');
  assert.equal(name, scheme);
  assert.equal(Number(cost), authConfig(this).PASSWORD_HASH_COST);
});

Then('the configuration is rejected', function (this: ScenarioContext) {
  assert.ok(this.require<string[]>('config-issues').length > 0);
});
