import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';
import { AuthConfigSection, TotpUtils, base32Decode, base32Encode } from '@archinest/core';
import { captureError } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

function config(world: ScenarioContext): AuthConfigSection {
  if (!world.has('totp-config')) world.store('totp-config', new AuthConfigSection());
  return world.require<AuthConfigSection>('totp-config');
}

function totp(world: ScenarioContext): TotpUtils {
  return new TotpUtils(config(world));
}

function secret(world: ScenarioContext): string {
  return world.require<string>('secret');
}

function now(world: ScenarioContext): number {
  return world.get<number>('epoch-ms') ?? Date.now();
}

function uri(world: ScenarioContext): URL {
  return new URL(world.require<string>('uri'));
}

Given('a valid secret {string}', function (this: ScenarioContext, value: string) {
  this.store('secret', value);
});

Given('the current epoch time is {int}', function (this: ScenarioContext, seconds: number) {
  this.store('epoch-ms', seconds * 1000);
});

Given('the TOTP window is {int}', function (this: ScenarioContext, window: number) {
  config(this).TOTP_WINDOW = window;
});

Given('the TOTP digits are {int}', function (this: ScenarioContext, digits: number) {
  config(this).TOTP_DIGITS = digits;
});

Given('the TOTP period is {int} seconds', function (this: ScenarioContext, seconds: number) {
  config(this).TOTP_PERIOD_SECONDS = seconds;
});

Given('the TOTP issuer is {string}', function (this: ScenarioContext, issuer: string) {
  config(this).TOTP_ISSUER = issuer;
});

Given('a TOTP code is generated', function (this: ScenarioContext) {
  this.store('code', totp(this).generateTotp(secret(this), now(this)));
});

Given('an invalid TOTP code {string}', function (this: ScenarioContext, code: string) {
  this.store('code', code);
});

Given('a TOTP code generated {int} periods from the current time', function (this: ScenarioContext, offset: number) {
  const shifted = now(this) + offset * config(this).TOTP_PERIOD_SECONDS * 1000;
  this.store('code', totp(this).generateTotp(secret(this), shifted));
});

When('a TOTP is generated', async function (this: ScenarioContext) {
  this.store(
    'error',
    await captureError(() => this.store('code', totp(this).generateTotp(secret(this), now(this)))),
  );
});

When('a secret key is generated', function (this: ScenarioContext) {
  this.store('secret', totp(this).generateSecretKey());
});

When('a secret key of {int} bytes is generated', function (this: ScenarioContext, length: number) {
  this.store('secret', totp(this).generateSecretKey(length));
});

When('a TOTP is generated from the generated secret key', function (this: ScenarioContext) {
  this.store('code', totp(this).generateTotp(secret(this), now(this)));
});

When('the TOTP code is verified', function (this: ScenarioContext) {
  this.store('verified', totp(this).verifyTotp(secret(this), this.require<string>('code'), now(this)));
});

When('the invalid TOTP code is verified', function (this: ScenarioContext) {
  this.store('verified', totp(this).verifyTotp(secret(this), this.require<string>('code'), now(this)));
});

When('the TOTP code {string} is checked', function (this: ScenarioContext, code: string) {
  this.store('verified', totp(this).verifyTotp(secret(this), code, now(this)));
});

When('a TOTP is generated at {int} seconds and at {int} seconds', function (this: ScenarioContext, first: number, second: number) {
  this.store('codes', [totp(this).generateTotp(secret(this), first * 1000), totp(this).generateTotp(secret(this), second * 1000)]);
});

When('a provisioning URI is built for the account {string}', function (this: ScenarioContext, account: string) {
  this.store('uri', totp(this).provisioningUri(secret(this), account));
});

When(
  'a provisioning URI is built for the account {string} with the issuer {string}',
  function (this: ScenarioContext, account: string, issuer: string) {
    this.store('uri', totp(this).provisioningUri(secret(this), account, issuer));
  },
);

When('the text {string} is base32 encoded and decoded', function (this: ScenarioContext, text: string) {
  this.store('decoded', base32Decode(base32Encode(Buffer.from(text))).toString());
});

When('the text {string} is base32 encoded', function (this: ScenarioContext, text: string) {
  this.store('encoded', base32Encode(Buffer.from(text)));
});

When('a TOTP setting {string} is set to {string}', function (this: ScenarioContext, field: string, value: string) {
  const target = new AuthConfigSection();
  Object.assign(target, { [field]: Number(value) });
  this.store('config-issues', target.validate());
});

Then('a TOTP code is returned', function (this: ScenarioContext) {
  assert.match(this.require<string>('code'), /^\d{6}$/);
});

Then('the TOTP verification should {word}', function (this: ScenarioContext, outcome: string) {
  assert.equal(this.require<boolean>('verified'), outcome === 'succeed');
});

Then('a secret key is returned', function (this: ScenarioContext) {
  assert.match(secret(this), /^[A-Z2-7]{32}$/);
});

Then('the secret key decodes to {int} bytes', function (this: ScenarioContext, length: number) {
  assert.equal(base32Decode(secret(this)).length, length);
});

Then('the code check reports not valid', function (this: ScenarioContext) {
  assert.equal(this.require<boolean>('verified'), false);
});

Then('the TOTP code is {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(this.require<string>('code'), expected);
});

Then('the TOTP code verifies', function (this: ScenarioContext) {
  assert.equal(totp(this).verifyTotp(secret(this), this.require<string>('code'), now(this)), true);
});

Then('the TOTP code has {int} digits', function (this: ScenarioContext, digits: number) {
  assert.equal(this.require<string>('code').length, digits);
  assert.match(this.require<string>('code'), /^\d+$/);
});

Then('both TOTP codes are equal', function (this: ScenarioContext) {
  const [first, second] = this.require<[string, string]>('codes');
  assert.equal(first, second);
});

Then('the provisioning URI uses the label {string}', function (this: ScenarioContext, label: string) {
  const parsed = uri(this);
  assert.equal(parsed.protocol, 'otpauth:');
  assert.equal(parsed.host, 'totp');
  assert.equal(parsed.pathname, `/${label}`);
});

Then('the provisioning URI carries the parameters', function (this: ScenarioContext, table: DataTable) {
  const parsed = uri(this);
  for (const [name, value] of table.raw()) {
    assert.equal(parsed.searchParams.get(name as string), value);
  }
});

Then('the provisioning URI has no issuer parameter', function (this: ScenarioContext) {
  assert.equal(uri(this).searchParams.has('issuer'), false);
});

Then('the decoded text is {string}', function (this: ScenarioContext, text: string) {
  assert.equal(this.require<string>('decoded'), text);
});

Then('the base32 text is {string}', function (this: ScenarioContext, text: string) {
  assert.equal(this.require<string>('encoded'), text);
});
