import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { BaseError, BaseUtils, LanguageType, localizeError, stableStringify } from '@archinest/core';
import { captureError } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';

function record(world: ScenarioContext, text: string): void {
  world.store('stable-strings', [...(world.get<string[]>('stable-strings') ?? []), text]);
  world.store('stable-string', text);
}

function entries(text: string): [string, number][] {
  return JSON.parse(text) as [string, number][];
}

When(/^I stringify the value (.+) stably$/, function (this: ScenarioContext, value: string) {
  record(this, stableStringify(JSON.parse(value) as unknown));
});

When('I stringify a list holding the bigint {word}', function (this: ScenarioContext, value: string) {
  record(this, stableStringify([BigInt(value)]));
});

When(/^I stringify a map with the entries (.+)$/, function (this: ScenarioContext, text: string) {
  record(this, stableStringify(new Map(entries(text))));
});

When(/^I stringify a set of (.+)$/, function (this: ScenarioContext, text: string) {
  record(this, stableStringify(new Set(JSON.parse(text) as number[])));
});

When('I stringify an object holding the date {string}', function (this: ScenarioContext, iso: string) {
  record(this, stableStringify({ at: new Date(iso) }));
});

When(/^I stringify an object holding a map with the entries (.+)$/, function (this: ScenarioContext, text: string) {
  record(this, stableStringify({ m: new Map(entries(text)) }));
});

Then(/^the stable string is (.+)$/, function (this: ScenarioContext, expected: string) {
  assert.equal(this.require<string>('stable-string'), expected);
});

Then('the two stable strings are identical', function (this: ScenarioContext) {
  const strings = this.require<string[]>('stable-strings');
  assert.equal(strings.length, 2);
  assert.equal(strings[0], strings[1]);
});

Given('an input phone number {string}', function (this: ScenarioContext, input: string) {
  this.store('input-number', input);
});

When('the phone number is sanitized', function (this: ScenarioContext) {
  this.store('sanitized', BaseUtils.sanitizeIranianLandlineOrPhoneNumber(this.require<string>('input-number')));
});

Then('the sanitized output should be {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(this.get('sanitized'), expected);
});

Given('a valid mobile phone number {string}', function (this: ScenarioContext, value: string) {
  this.store('value', value);
});

Given('an invalid mobile phone number {string}', function (this: ScenarioContext, value: string) {
  this.store('value', value);
});

Given('a valid landline phone number {string}', function (this: ScenarioContext, value: string) {
  this.store('value', value);
});

Given('an invalid landline phone number {string}', function (this: ScenarioContext, value: string) {
  this.store('value', value);
});

Given('a valid national code {string}', function (this: ScenarioContext, value: string) {
  this.store('value', value);
});

Given('an invalid national code {string}', function (this: ScenarioContext, value: string) {
  this.store('value', value);
});

async function validate(world: ScenarioContext, validator: (value: string) => void): Promise<void> {
  world.store('validation-error', await captureError(() => validator(world.require<string>('value'))));
}

When('the phone number is validated', async function (this: ScenarioContext) {
  await validate(this, (value) => BaseUtils.validateIranianPhoneNumber(value));
});

When('the phone number validation is attempted', async function (this: ScenarioContext) {
  await validate(this, (value) => BaseUtils.validateIranianPhoneNumber(value));
});

When('the landline number is validated', async function (this: ScenarioContext) {
  await validate(this, (value) => BaseUtils.validateIranianLandlineNumber(value));
});

When('the landline number validation is attempted', async function (this: ScenarioContext) {
  await validate(this, (value) => BaseUtils.validateIranianLandlineNumber(value));
});

When('the national code is validated', async function (this: ScenarioContext) {
  await validate(this, (value) => BaseUtils.validateIranianNationalCodePattern(value));
});

When('the national code validation is attempted', async function (this: ScenarioContext) {
  await validate(this, (value) => BaseUtils.validateIranianNationalCodePattern(value));
});

Then('the validation should succeed', function (this: ScenarioContext) {
  assert.equal(this.get('validation-error'), undefined);
  assert.notEqual(this.get('is-valid'), false);
});

Then('the validation should fail', function (this: ScenarioContext) {
  assert.ok(this.get('validation-error') !== undefined || this.get('is-valid') === false);
});

Then('an error message {string} should be raised', function (this: ScenarioContext, message: string) {
  const error = this.get<unknown>('validation-error');
  if (error instanceof BaseError) assert.equal(localizeError(error, LanguageType.FA), message);
  else assert.equal(this.get('exception-message'), message);
});
