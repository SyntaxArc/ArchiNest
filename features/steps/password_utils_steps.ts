import assert from 'node:assert/strict';
import { pbkdf2Sync, randomBytes, scryptSync } from 'node:crypto';
import { Given, Then, When } from '@cucumber/cucumber';
import { AuthConfigSection, InvalidPasswordError, PasswordUtils } from '@archinest/core';
import { captureError, configIssues } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';

function authConfig(world: ScenarioContext): AuthConfigSection {
  if (!world.has('auth-config')) {
    const config = new AuthConfigSection();
    config.PASSWORD_POLICY.HASH_ITERATIONS = 2000;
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
  authConfig(this).PASSWORD_POLICY.HISTORY_SIZE = size;
});

When('the password is hashed', async function (this: ScenarioContext) {
  this.store('hash', await utils(this).hashPassword(this.require<string>('password')));
});

function legacyHash(world: ScenarioContext, iterations: number): string {
  const salt = randomBytes(authConfig(world).PASSWORD_POLICY.SALT_LENGTH);
  const derived = pbkdf2Sync(world.require<string>('password'), salt, iterations, 32, 'sha256');
  return Buffer.concat([salt, derived]).toString('base64');
}

Given('the password is hashed in the legacy format with the configured iteration count', function (this: ScenarioContext) {
  this.store('hash', legacyHash(this, authConfig(this).PASSWORD_POLICY.HASH_ITERATIONS));
});

Given('the password is hashed in the legacy format with {int} iterations', function (this: ScenarioContext, iterations: number) {
  this.store('hash', legacyHash(this, iterations));
});

Given('the password is hashed with scrypt as ArchiNest 0.1 did', function (this: ScenarioContext) {
  const salt = randomBytes(16);
  const derived = scryptSync(this.require<string>('password'), salt, 32, { N: 1024, r: 8, p: 1 });
  this.store('hash', ['scrypt', 1024, 8, 1, salt.toString('base64'), derived.toString('base64')].join('$'));
});

When('the password is verified', async function (this: ScenarioContext) {
  this.store('verified', await utils(this).verifyPassword(this.require<string>('password'), this.require<string>('hash')));
});

When('a different password {string} is verified', async function (this: ScenarioContext, other: string) {
  this.store('verified', await utils(this).verifyPassword(other, this.require<string>('hash')));
});

When('the password is verified with the iteration setting changed to {int}', async function (this: ScenarioContext, iterations: number) {
  authConfig(this).PASSWORD_POLICY.HASH_ITERATIONS = iterations;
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
  this.store('config-issues', configIssues({ AUTH__PASSWORD_POLICY__HISTORY_SIZE: String(size) }));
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

Then('the stored hash uses the {string} scheme with the configured iteration count', function (this: ScenarioContext, scheme: string) {
  const [name, iterations] = this.require<string>('hash').split('$');
  assert.equal(name, scheme);
  assert.equal(Number(iterations), authConfig(this).PASSWORD_POLICY.HASH_ITERATIONS);
});

Then('the configuration is rejected', function (this: ScenarioContext) {
  assert.ok(this.require<readonly string[]>('config-issues').length > 0);
});
