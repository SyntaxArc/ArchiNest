import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import type { ScenarioContext } from '../scenario_context.js';

When('I request {string}', async function (this: ScenarioContext, path: string) {
  await this.send('GET', path);
});

Then('the response status is {int}', function (this: ScenarioContext, status: number) {
  assert.equal(this.status, status, JSON.stringify(this.body));
});

Then('the error code is {string}', function (this: ScenarioContext, code: string) {
  assert.equal(this.body['code'], code);
});

Then('the response has the header {string}', function (this: ScenarioContext, name: string) {
  assert.ok(this.headers.has(name));
});

Then('the check {string} is {string}', function (this: ScenarioContext, name: string, status: string) {
  const checks = this.body['checks'] as Record<string, { status: string }>;
  assert.equal(checks[name]?.status, status);
});
