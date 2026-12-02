import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { stableStringify } from '@archinest/core';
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
