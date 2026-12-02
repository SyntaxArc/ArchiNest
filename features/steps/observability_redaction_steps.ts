import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { isSensitiveKey, redactHeaders, redactSensitive, redactUrl } from '@archinest/observability';
import type { ScenarioContext } from '../scenario_context.js';

function result<T>(world: ScenarioContext): T {
  return world.require<T>('redaction-result');
}

When('I redact the following JSON document', function (this: ScenarioContext, document: string) {
  this.store('redaction-result', redactSensitive(JSON.parse(document) as unknown));
});

When('I redact an object that references itself', function (this: ScenarioContext) {
  const value: Record<string, unknown> = { name: 'loop', password: 'p' };
  value['self'] = value;
  this.store('redaction-result', redactSensitive(value));
});

When('I redact a structure nested {int} levels deep with a maximum depth of {int}', function (this: ScenarioContext, levels: number, depth: number) {
  let value: Record<string, unknown> = { leaf: true };
  for (let level = 0; level < levels; level += 1) value = { next: value };
  this.store('redaction-result', redactSensitive(value, { maxDepth: depth }));
});

When('I redact an Error with cause {string} and a token property {string}', function (this: ScenarioContext, cause: string, token: string) {
  const error = Object.assign(new Error('outer failure', { cause: new Error(cause) }), { token });
  this.store('redaction-result', redactSensitive(error));
});

When('I redact an object holding a Date and a class instance', function (this: ScenarioContext) {
  const moment = new Date(0);
  const instance = new (class Handle { secret = 'kept because the prototype is not plain'; })();
  this.store('redaction-input', { moment, instance });
  this.store('redaction-result', redactSensitive({ moment, instance }));
});

When('I redact the headers authorization {string}, cookie {string} and accept {string}', function (this: ScenarioContext, authorization: string, cookie: string, accept: string) {
  this.store('redaction-result', redactHeaders({ authorization, cookie, accept }));
});

When('I redact the URL {string}', function (this: ScenarioContext, url: string) {
  this.store('redaction-result', redactUrl(url));
});

When('I redact the URL {string} with the fields {string} and censor {string}', function (this: ScenarioContext, url: string, fields: string, censor: string) {
  this.store('redaction-result', redactUrl(url, { fields: fields.split(','), censor }));
});

When('I check whether the key {string} is sensitive', function (this: ScenarioContext, key: string) {
  this.store('redaction-result', isSensitiveKey(key));
});

Then('the redacted document should equal', function (this: ScenarioContext, expected: string) {
  assert.deepEqual(result(this), JSON.parse(expected));
});

Then('the redacted value should mark the cycle as {string}', function (this: ScenarioContext, marker: string) {
  assert.equal(result<Record<string, unknown>>(this)['self'], marker);
  assert.equal(result<Record<string, unknown>>(this)['password'], '***');
});

Then('the redacted value should contain {string} where the depth ran out', function (this: ScenarioContext, marker: string) {
  assert.ok(JSON.stringify(result(this)).includes(marker));
});

Then('the redacted error should keep its type, message and cause and censor the token', function (this: ScenarioContext) {
  const copy = result<Record<string, unknown>>(this);
  assert.equal(copy['type'], 'Error');
  assert.equal(copy['message'], 'outer failure');
  assert.equal((copy['cause'] as Record<string, unknown>)['message'], 'inner');
  assert.equal(copy['token'], '***');
});

Then('the Date and the class instance should be returned unchanged', function (this: ScenarioContext) {
  const input = this.require<Record<string, unknown>>('redaction-input');
  const output = result<Record<string, unknown>>(this);
  assert.equal(output['moment'], input['moment']);
  assert.equal(output['instance'], input['instance']);
});

Then('the redacted headers should be authorization {string}, cookie {string} and accept {string}', function (this: ScenarioContext, authorization: string, cookie: string, accept: string) {
  assert.deepEqual(result(this), { authorization, cookie, accept });
});

Then('the redacted URL should be {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(result(this), expected);
});

Then('the key sensitivity should be {word}', function (this: ScenarioContext, expected: string) {
  assert.equal(result(this), expected === 'true');
});
