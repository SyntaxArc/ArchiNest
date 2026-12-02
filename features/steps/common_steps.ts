import assert from 'node:assert/strict';
import { Then } from '@cucumber/cucumber';
import { BaseError } from '@archinest/core';
import type { ScenarioContext } from '../scenario_context.js';

function lastError(world: ScenarioContext): unknown {
  return world.get('error');
}

Then('the operation should succeed', function (this: ScenarioContext) {
  const error = lastError(this);
  assert.equal(error, undefined, error instanceof Error ? `unexpected ${error.name}: ${error.message}` : 'unexpected error');
});

Then('the operation should fail with {word}', function (this: ScenarioContext, name: string) {
  const error = lastError(this);
  assert.ok(error instanceof Error, `expected ${name} but the operation succeeded`);
  assert.equal(error.constructor.name, name, `expected ${name} but received ${error.constructor.name}: ${error.message}`);
});

Then('the operation should fail with an error that is a {word}', function (this: ScenarioContext, name: string) {
  const error = lastError(this);
  assert.ok(error instanceof Error, `expected a ${name} but the operation succeeded`);
  const chain: string[] = [];
  for (let prototype: unknown = Object.getPrototypeOf(error); prototype !== null; prototype = Object.getPrototypeOf(prototype)) {
    chain.push((prototype as { constructor: { name: string } }).constructor.name);
  }
  assert.ok(chain.includes(name), `expected ${error.constructor.name} to extend ${name}; chain: ${chain.join(' > ')}`);
});

Then('the error code should be {string}', function (this: ScenarioContext, code: string) {
  const error = lastError(this);
  assert.ok(error instanceof BaseError, 'the last error is not a BaseError');
  assert.equal(error.code, code);
});

Then('the error status should be {int}', function (this: ScenarioContext, status: number) {
  const error = lastError(this);
  assert.ok(error instanceof BaseError, 'the last error is not a BaseError');
  assert.equal(error.httpStatus, status);
});
