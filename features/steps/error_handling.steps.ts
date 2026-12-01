import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';
import { BaseError, DatabaseQueryError, RateLimitExceededError, toErrorBody } from '@archinest/core';
import type { ErrorResponseBody } from '@archinest/core';
import { createDomainError, domainErrorClass, domainErrorNames } from '../support/error-classes.js';
import { startErrorHandlingApp } from '../support/error-handling-app.js';
import { captureError } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

interface HttpOutcome {
  status: number;
  text: string;
  json: Record<string, unknown> | undefined;
}

function origin(world: ScenarioContext): string {
  return world.require<string>('origin');
}

function outcome(world: ScenarioContext): HttpOutcome {
  return world.require<HttpOutcome>('http');
}

function body(world: ScenarioContext): ErrorResponseBody {
  return world.require<ErrorResponseBody>('body');
}

async function request(world: ScenarioContext, path: string): Promise<void> {
  const response = await fetch(`${origin(world)}${path}`);
  const text = await response.text();
  let json: Record<string, unknown> | undefined;
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    json = undefined;
  }
  world.store('http', { status: response.status, text, json });
}

Given('an error type {string}', function (this: ScenarioContext, name: string) {
  this.store('error', createDomainError(name));
});

Given(
  'an error with code {string}, message {string} and details',
  function (this: ScenarioContext, code: string, message: string, table: DataTable) {
    this.store('error', createDomainError('AlreadyExistsError', table.rowsHash(), { code, message }));
  },
);

Given('a raised error {string} with message {string}', function (this: ScenarioContext, kind: string, message: string) {
  const constructors: Record<string, ErrorConstructor> = { TypeError, Error, RangeError };
  const Constructor = constructors[kind] ?? Error;
  this.store('raised', new Constructor(message));
});

Given('a Nest application with the domain exception filter', async function (this: ScenarioContext) {
  const running = await startErrorHandlingApp();
  this.store('origin', running.origin);
  this.onCleanup(() => running.app.close());
});

When('an error detail is created', function (this: ScenarioContext) {
  this.store('body', toErrorBody(this.require<BaseError>('error')));
});

When('the error is converted to a response body', function (this: ScenarioContext) {
  this.store('body', toErrorBody(this.require<BaseError>('error')));
});

When('the error is captured', async function (this: ScenarioContext) {
  const raised = this.require<Error>('raised');
  this.store('captured', await captureError(() => {
    throw raised;
  }));
});

When('the error is wrapped as the cause of a DatabaseQueryError', function (this: ScenarioContext) {
  this.store('error', new DatabaseQueryError(undefined, { cause: this.require<Error>('raised') }));
});

When('I inspect constructors of public BaseError subclasses', function (this: ScenarioContext) {
  this.store('constructed', domainErrorNames().map((name) => createDomainError(name)));
});

When('an endpoint raises {string} error', async function (this: ScenarioContext, name: string) {
  await request(this, `/raise/${name}`);
});

When(
  'an endpoint raises {string} error with the reference {string}',
  async function (this: ScenarioContext, name: string, reference: string) {
    await request(this, `/raise/${name}?details=${encodeURIComponent(reference)}`);
  },
);

When('an endpoint raises an unexpected plain exception', async function (this: ScenarioContext) {
  await request(this, '/raise/unexpected/plain');
});

When('a RateLimitExceededError is created with a retry delay of {int} seconds', function (this: ScenarioContext, seconds: number) {
  this.store('error', new RateLimitExceededError({ retryAfterSeconds: seconds }));
});

Then('the default message should be {string}', function (this: ScenarioContext, message: string) {
  assert.equal(this.require<BaseError>('error').message, message);
  assert.equal(domainErrorClass(this.require<BaseError>('error').constructor.name).defaultMessage, message);
});

Then('the response body should contain code {string}', function (this: ScenarioContext, code: string) {
  assert.equal(body(this).code, code);
});

Then('the response body should contain message {string}', function (this: ScenarioContext, message: string) {
  assert.equal(body(this).message, message);
});

Then('the response body status should be {int}', function (this: ScenarioContext, status: number) {
  assert.equal(body(this).statusCode, status);
});

Then('it should carry the message {string}', function (this: ScenarioContext, message: string) {
  const captured = this.require<Error>('captured');
  assert.equal(captured.message, message);
  assert.equal(captured, this.require<Error>('raised'));
});

Then('the wrapped error should keep the original as its cause', function (this: ScenarioContext) {
  assert.equal(this.require<BaseError>('error').cause, this.require<Error>('raised'));
});

Then('all public error classes should construct with a code, a status and a message', function (this: ScenarioContext) {
  const constructed = this.require<BaseError[]>('constructed');
  assert.ok(constructed.length >= 80, `only ${constructed.length} error classes were found`);
  for (const error of constructed) {
    assert.ok(error.code.length > 0, `${error.name} has no code`);
    assert.ok(error.httpStatus >= 400 && error.httpStatus <= 599, `${error.name} has status ${error.httpStatus}`);
    assert.ok(error.message.length > 0, `${error.name} has no message`);
    assert.equal(error.name, error.constructor.name);
  }
});

Then('all constructed errors should be instances of BaseError and Error', function (this: ScenarioContext) {
  for (const error of this.require<unknown[]>('constructed')) {
    assert.ok(error instanceof BaseError && error instanceof Error);
  }
});

Then('the response should have HTTP status code {int}', function (this: ScenarioContext, status: number) {
  assert.equal(outcome(this).status, status);
});

Then('the response should contain error code {string}', function (this: ScenarioContext, code: string) {
  assert.equal(outcome(this).json?.['code'], code);
});

Then('the response should contain message {string}', function (this: ScenarioContext, message: string) {
  assert.equal(outcome(this).json?.['message'], message);
});

Then(
  'the response JSON should have the keys {string}, {string} and {string}',
  function (this: ScenarioContext, first: string, second: string, third: string) {
    assert.deepEqual(Object.keys(outcome(this).json ?? {}).sort(), [first, second, third].sort());
  },
);

Then('the response details should contain the reference {string}', function (this: ScenarioContext, reference: string) {
  const details = outcome(this).json?.['details'] as Record<string, unknown> | undefined;
  assert.equal(details?.['reference'], reference);
});

Then('the response details should list the requirement {string}', function (this: ScenarioContext, requirement: string) {
  const details = outcome(this).json?.['details'] as { requirements?: string[] } | undefined;
  assert.deepEqual(details?.requirements, [requirement]);
});

Then('the response should not contain details', function (this: ScenarioContext) {
  assert.equal(outcome(this).json !== undefined && 'details' in outcome(this).json!, false);
});

Then('the response text should not contain {string}', function (this: ScenarioContext, text: string) {
  assert.equal(outcome(this).text.includes(text), false);
});

Then('the response should not contain an error code', function (this: ScenarioContext) {
  assert.equal(outcome(this).json?.['code'], undefined);
});

Then('the error should expose a retry delay of {int} seconds', function (this: ScenarioContext, seconds: number) {
  assert.equal(this.require<RateLimitExceededError>('error').retryAfterSeconds, seconds);
});
