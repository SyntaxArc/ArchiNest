import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';
import { AuthConfigSection, InvalidArgumentError, InvalidTokenError, TotpUtils, base32Decode, base32Encode } from '@archinest/core';
import { captureError, configIssues } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';

function config(world: ScenarioContext): AuthConfigSection {
  if (!world.has('totp-config')) {
    const created = new AuthConfigSection();
    created.TOTP.SECRET_KEY = 'totp-feature-master-key';
    world.store('totp-config', created);
  }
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
  config(this).TOTP.VERIFICATION_WINDOW = window;
});

Given('the TOTP digits are {int}', function (this: ScenarioContext, digits: number) {
  config(this).TOTP.LENGTH = digits;
});

Given('the TOTP period is {int} seconds', function (this: ScenarioContext, seconds: number) {
  config(this).TOTP.TIME_STEP = seconds;
});

Given('the TOTP issuer is {string}', function (this: ScenarioContext, issuer: string) {
  config(this).TOTP.ISSUER = issuer;
});

function generate(world: ScenarioContext, at = now(world)): void {
  const { code, expiresAt } = totp(world).generateTotp(secret(world), at);
  world.store('code', code);
  world.store('expires-at', expiresAt);
}

Given('a TOTP code is generated', function (this: ScenarioContext) {
  generate(this);
});

Given('an invalid TOTP code {string}', function (this: ScenarioContext, code: string) {
  this.store('code', code);
});

Given('a TOTP code generated {int} periods from the current time', function (this: ScenarioContext, offset: number) {
  const shifted = now(this) + offset * config(this).TOTP.TIME_STEP * 1000;
  generate(this, shifted);
});

When('a TOTP is generated', async function (this: ScenarioContext) {
  this.store('epoch-ms', now(this));
  this.store('error', await captureError(() => generate(this)));
});

When('a secret key is generated', function (this: ScenarioContext) {
  this.store('secret', totp(this).generateSecretKey());
});

When('a secret key is generated without a TOTP master key', async function (this: ScenarioContext) {
  config(this).TOTP.SECRET_KEY = '';
  this.store('error', await captureError(() => totp(this).generateSecretKey()));
});

Given('a replay guard that remembers used time steps', function (this: ScenarioContext) {
  this.store('used-steps', new Set<number>());
  this.store('asked-steps', [] as number[]);
});

async function verifyOnce(world: ScenarioContext): Promise<void> {
  const used = world.require<Set<number>>('used-steps');
  const guard = (step: number): boolean => {
    world.require<number[]>('asked-steps').push(step);
    if (used.has(step)) return false;
    used.add(step);
    return true;
  };
  world.store('verified', await totp(world).verifyTotpOnce(secret(world), world.require<string>('code'), guard, now(world)));
}

When('the TOTP code is verified with the replay guard', async function (this: ScenarioContext) {
  await verifyOnce(this);
});

When('the invalid TOTP code is verified with the replay guard', async function (this: ScenarioContext) {
  await verifyOnce(this);
});

Then(/^the replay guard was asked about (\d+) time steps?$/, function (this: ScenarioContext, count: string) {
  assert.equal(this.require<number[]>('asked-steps').length, Number(count));
});

Then('the secret key generation raises InvalidArgumentError', function (this: ScenarioContext) {
  assert.ok(this.get('error') instanceof InvalidArgumentError);
});

When('a TOTP is generated from the generated secret key', function (this: ScenarioContext) {
  generate(this);
});

When('the TOTP code is verified', function (this: ScenarioContext) {
  this.store('verified', totp(this).verifyTotp(secret(this), this.require<string>('code'), now(this)));
});

When('the invalid TOTP code is verified', function (this: ScenarioContext) {
  this.store('verified', totp(this).verifyTotp(secret(this), this.require<string>('code'), now(this)));
});

When('the TOTP code {string} is checked', async function (this: ScenarioContext, code: string) {
  this.store('error', await captureError(() => this.store('verified', totp(this).verifyTotp(secret(this), code, now(this)))));
});

When('a TOTP is generated at {int} seconds and at {int} seconds', function (this: ScenarioContext, first: number, second: number) {
  this.store('codes', [first, second].map((at) => totp(this).generateTotp(secret(this), at * 1000).code));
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
  this.store('config-issues', configIssues({ [`AUTH__TOTP__${field}`]: value }));
});

Then('a TOTP code is returned', function (this: ScenarioContext) {
  assert.match(this.require<string>('code'), /^\d{6}$/);
});

Then('an expiration time is provided', function (this: ScenarioContext) {
  assert.ok(this.require<Date>('expires-at').getTime() > now(this));
});

Then('the expiration is no later than the verification window allows', function (this: ScenarioContext) {
  const { TIME_STEP, VERIFICATION_WINDOW } = config(this).TOTP;
  const lastStep = Math.floor(now(this) / 1000 / TIME_STEP) + VERIFICATION_WINDOW;
  assert.ok(this.require<Date>('expires-at').getTime() <= (lastStep + 1) * TIME_STEP * 1000);
});

Then('the code check raises InvalidTokenError', function (this: ScenarioContext) {
  assert.ok(this.get('error') instanceof InvalidTokenError);
});

Then('the TOTP verification should {word}', function (this: ScenarioContext, outcome: string) {
  assert.equal(this.require<boolean>('verified'), outcome === 'succeed');
});

Then('a secret key is returned', function (this: ScenarioContext) {
  assert.match(secret(this), /^[A-Z2-7]{32}$/);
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
