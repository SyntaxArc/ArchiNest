import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { StringUtils } from '@archinest/core';
import type { ScenarioContext } from '../scenario_context.js';

function withZwnj(text: string): string {
  return text.replaceAll('<ZWNJ>', '\u200c');
}

function text(world: ScenarioContext): string {
  return world.require<string>('text');
}

function apply(world: ScenarioContext, operation: (value: string) => unknown): void {
  world.store('result-text', operation(text(world)));
}

Given('a text with Arabic vowels {string}', function (this: ScenarioContext, value: string) {
  this.store('text', value);
});

Given('a text with unnormalized Persian characters {string}', function (this: ScenarioContext, value: string) {
  this.store('text', value);
});

Given('a text with mixed punctuation {string}', function (this: ScenarioContext, value: string) {
  this.store('text', value);
});

Given('a text with Persian numbers {string}', function (this: ScenarioContext, value: string) {
  this.store('text', value);
});

Given('a text with English numbers {string}', function (this: ScenarioContext, value: string) {
  this.store('text', value);
});

Given(/^a text with spacing issues "(.*)"$/, function (this: ScenarioContext, value: string) {
  this.store('text', withZwnj(value));
});

Given('a text with punctuation {string}', function (this: ScenarioContext, value: string) {
  this.store('text', value);
});

Given('a text containing a URL {string}', function (this: ScenarioContext, value: string) {
  this.store('text', value);
});

Given('a text containing an email {string}', function (this: ScenarioContext, value: string) {
  this.store('text', value);
});

Given('a text containing a phone number {string}', function (this: ScenarioContext, value: string) {
  this.store('text', value);
});

Given('a text containing emojis {string}', function (this: ScenarioContext, value: string) {
  this.store('text', value);
});

Given('a text containing numbers {string}', function (this: ScenarioContext, value: string) {
  this.store('text', value);
});

Given(/^a text containing currency symbols "(.*)"$/, function (this: ScenarioContext, value: string) {
  this.store('text', value);
});

Given('an empty string {string}', function (this: ScenarioContext, value: string) {
  this.store('text', value);
});

Given('a None string', function (this: ScenarioContext) {
  this.store('text', null);
});

Given('a complex text {string}', function (this: ScenarioContext, value: string) {
  this.store('text', value);
});

Given('a text {string}', function (this: ScenarioContext, value: string) {
  this.store('text', value);
});

When('the Arabic vowels are removed', function (this: ScenarioContext) {
  apply(this, (value) => StringUtils.normalizePersianText(value));
});

When('the Persian characters are normalized', function (this: ScenarioContext) {
  apply(this, (value) => StringUtils.normalizePersianChars(value));
});

When('the punctuation is normalized', function (this: ScenarioContext) {
  apply(this, (value) => StringUtils.normalizePunctuation(value));
});

When('the numbers are normalized', function (this: ScenarioContext) {
  apply(this, (value) => StringUtils.normalizeNumbers(value));
});

When('the spacing is cleaned', function (this: ScenarioContext) {
  apply(this, (value) => StringUtils.cleanSpacing(value));
});

When('the spacing is cleaned keeping zero-width non-joiners', function (this: ScenarioContext) {
  apply(this, (value) => StringUtils.cleanSpacing(value, { keepZwnj: true }));
});

When('the punctuation is removed', function (this: ScenarioContext) {
  apply(this, (value) => StringUtils.normalizePersianText(value, { removePunctuation: true }));
});

When('URLs are masked', function (this: ScenarioContext) {
  apply(this, (value) => StringUtils.normalizePersianText(value, { maskUrls: true }));
});

When('emails are masked', function (this: ScenarioContext) {
  apply(this, (value) => StringUtils.normalizePersianText(value, { maskEmails: true }));
});

When('phone numbers are masked', function (this: ScenarioContext) {
  apply(this, (value) => StringUtils.normalizePersianText(value, { maskPhones: true }));
});

When('the English numbers are converted to Persian', function (this: ScenarioContext) {
  apply(this, (value) => StringUtils.convertEnglishNumberToPersian(value));
});

When('emojis are removed', function (this: ScenarioContext) {
  apply(this, (value) => StringUtils.removeEmoji(value));
});

When('numbers are replaced with a mask', function (this: ScenarioContext) {
  apply(this, (value) => StringUtils.normalizePersianText(value, { maskAllNumbers: true }));
});

When('numbers are replaced with the mask {string}', function (this: ScenarioContext, mask: string) {
  apply(this, (value) => StringUtils.normalizePersianText(value, { maskAllNumbers: true, numberMask: mask }));
});

When('currencies are replaced with a mask', function (this: ScenarioContext) {
  apply(this, (value) => StringUtils.normalizePersianText(value, { maskCurrencies: true }));
});

When('checking if the string is empty', function (this: ScenarioContext) {
  this.store('result', StringUtils.isStringNoneOrEmpty(this.require<string | null>('text')));
});

When('full text normalization is applied', function (this: ScenarioContext) {
  apply(this, (value) => StringUtils.normalizePersianText(value, { removeEmojis: true }));
});

When('punctuation spacing is applied', function (this: ScenarioContext) {
  apply(this, (value) => StringUtils.normalizePunctuationSpacing(value));
});

When('it is converted to camel case', function (this: ScenarioContext) {
  apply(this, (value) => StringUtils.snakeToCamelCase(value));
});

When('the value is formatted with thousand separators', function (this: ScenarioContext) {
  apply(this, (value) => StringUtils.convertAdd3digitDelimiter(/^\d+$/.test(value) ? Number(value) : value));
});

Then(/^the resulting text should be "(.*)"$/, function (this: ScenarioContext, expected: string) {
  assert.equal(this.get('result-text'), withZwnj(expected));
});

Then(/^the result should be (True|False)$/, function (this: ScenarioContext, expected: string) {
  assert.equal(this.get('result'), expected === 'True');
});
