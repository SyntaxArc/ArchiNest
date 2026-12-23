import assert from 'node:assert/strict';
import {
  BaseError,
  InternalError,
  localizeError,
  LanguageType,
  NotFoundError,
  requestValidation,
} from '@archinest/core';
import type { GrpcExceptionFilterOptions } from '@archinest/grpc';
import { Given, Then, When } from '@cucumber/cucumber';
import { status } from '@grpc/grpc-js';
import type { Metadata, ServiceError } from '@grpc/grpc-js';
import { IsInt, validateSync } from 'class-validator';
import { createDomainError } from '../test_helpers.js';
import { grpcServer, invoke, startGrpcServer } from '../test_grpc.js';
import type { RpcOutcome } from '../test_grpc.js';
import type { ScenarioContext } from '../scenario_context.js';

const SECRET_VALUE = 'secret-client-value';
const EXAMPLE_DETAILS = { test_key: 'test_value', user_id: '123' };

class Profile {
  @IsInt()
  age: unknown = SECRET_VALUE;
}

const languageFromMetadata = (metadata: Metadata): LanguageType =>
  metadata.get('lang')[0] === 'FA' ? LanguageType.FA : LanguageType.EN;

async function call(world: ScenarioContext, raise: () => unknown, lang = 'EN'): Promise<void> {
  await startGrpcServer(world, {
    behaviour: { unary: () => raise() },
    errors: { language: languageFromMetadata },
  });
  world.store('grpc.outcome', await invoke(grpcServer(world).url, 'unary_unary', { metadata: { lang } }));
}

function raising(world: ScenarioContext, error: BaseError, lang?: string): Promise<void> {
  world.store('error', error);
  return call(world, () => {
    throw error;
  }, lang);
}

function failure(world: ScenarioContext): ServiceError {
  const { error } = world.require<RpcOutcome>('grpc.outcome');
  assert.ok(error !== undefined, 'the gRPC call should have failed');
  return error;
}

function additionalData(world: ScenarioContext, key: string): string {
  const [value] = failure(world).metadata.get(key);
  assert.equal(typeof value, 'string', `trailing metadata "${key}" is missing`);
  return value as string;
}

Then('the gRPC status should be {int}', function (this: ScenarioContext, code: number) {
  assert.equal(this.require<BaseError>('error').grpcStatus, code);
});

When('a gRPC method raises {string} error', async function (this: ScenarioContext, name: string) {
  await raising(this, createDomainError(name));
});

When('a gRPC method raises {string} error with additional data', async function (this: ScenarioContext, name: string) {
  await raising(this, createDomainError(name, EXAMPLE_DETAILS));
});

When(
  'a gRPC method raises {string} validation error with value {string} in language {string}',
  async function (this: ScenarioContext, name: string, value: string, lang: string) {
    await raising(this, createDomainError(name, { value }), lang);
  },
);

When('a gRPC method receives invalid request', async function (this: ScenarioContext) {
  this.store('error', createDomainError('InvalidArgumentError'));
  await call(this, () => {
    throw validateSync(new Profile());
  });
});

When('a gRPC method raises an unexpected exception', async function (this: ScenarioContext) {
  this.store('error', new InternalError());
  await call(this, () => {
    throw new TypeError('Unexpected error');
  });
});

When('a gRPC method raises a client error holding a UUID, a date and a big integer', async function (this: ScenarioContext) {
  await raising(this, new NotFoundError({ id: crypto.randomUUID(), at: new Date(), amount: 12n }));
});

When(
  'a gRPC method raises a client error holding {int} characters of additional data',
  async function (this: ScenarioContext, length: number) {
    await raising(this, new NotFoundError({ blob: 'x'.repeat(length) }));
  },
);

async function server(world: ScenarioContext, errors: GrpcExceptionFilterOptions): Promise<void> {
  world.store('grpc.raise', 'validation');
  await startGrpcServer(world, {
    errors,
    behaviour: {
      unary: () => {
        const throwErrors = (): never => {
          throw validateSync(new Profile());
        };
        return world.require('grpc.raise') === 'validation' ? throwErrors() : requestValidation(throwErrors);
      },
    },
  });
}

Given('a gRPC server using the exception filter', async function (this: ScenarioContext) {
  await server(this, {});
});

Given('a gRPC server using the internal-validation exception filter', async function (this: ScenarioContext) {
  await server(this, { validationErrorsAsInternal: true });
});

When('a unary RPC whose handler raises a validation error is invoked', async function (this: ScenarioContext) {
  this.store('grpc.outcome', await invoke(grpcServer(this).url, 'unary_unary'));
});

When('a unary RPC whose handler validates the request is invoked', async function (this: ScenarioContext) {
  this.store('grpc.raise', 'request_validation');
  this.store('grpc.outcome', await invoke(grpcServer(this).url, 'unary_unary'));
});

Then('the gRPC unary call should fail with status {word}', function (this: ScenarioContext, name: keyof typeof status) {
  assert.equal(failure(this).code, status[name]);
});

Then('the gRPC unary failure should not expose {string}', function (this: ScenarioContext, text: string) {
  const error = failure(this);
  const exposed = `${error.details} ${JSON.stringify(error.metadata.getMap())}`;
  assert.ok(!exposed.includes(text), exposed);
});

Then('the gRPC call should fail with status code {int}', function (this: ScenarioContext, code: number) {
  assert.equal(failure(this).code, code);
});

Then('the gRPC call should fail', function (this: ScenarioContext) {
  failure(this);
});

Then('the gRPC error message should contain {string}', function (this: ScenarioContext, part: string) {
  assert.ok(failure(this).details.includes(part), failure(this).details);
});

Then('the gRPC error code should be {string}', function (this: ScenarioContext, code: string) {
  assert.equal(this.require<BaseError>('error').code, code);
});

Then('the gRPC error should not expose the internal failure', function (this: ScenarioContext) {
  const error = failure(this);
  const exposed = `${error.details} ${JSON.stringify(error.metadata.getMap())}`;
  for (const leaked of ['Unexpected error', 'TypeError']) assert.ok(!exposed.includes(leaked), exposed);
});

Then('the trailing metadata should contain {string} key', function (this: ScenarioContext, key: string) {
  additionalData(this, key);
});

Then('the trailing metadata should hold no {string} key', function (this: ScenarioContext, key: string) {
  assert.deepEqual(failure(this).metadata.get(key), []);
});

Then('the trailing metadata {string} should be valid JSON', function (this: ScenarioContext, key: string) {
  assert.equal(typeof JSON.parse(additionalData(this, key)), 'object');
});

Then('the trailing metadata {string} should be the truncation marker', function (this: ScenarioContext, key: string) {
  assert.deepEqual(JSON.parse(additionalData(this, key)), { truncated: true });
});

Then("the error message should match the error's get_message\\() result", function (this: ScenarioContext) {
  assert.equal(failure(this).details, localizeError(this.require<BaseError>('error'), LanguageType.EN));
});

