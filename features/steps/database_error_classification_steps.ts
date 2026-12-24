import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import * as core from '@archinest/core';
import { BaseError, classifySqlState } from '@archinest/core';
import { isPrismaError, mapPrismaError } from '@archinest/postgres-prisma';
import { isDatabaseError, mapTypeOrmError } from '@archinest/postgres-typeorm';
import { EntityNotFoundError, QueryFailedError } from 'typeorm';
import type { ScenarioContext } from '../scenario_context.js';

type ErrorConstructor = new (...arguments_: unknown[]) => BaseError;

function driverError(message: string, fields: Record<string, unknown>): Error {
  return Object.assign(new Error(message), fields);
}

function failedQuery(driver: Error): QueryFailedError {
  return new QueryFailedError('SELECT 1', [], driver);
}

function errorClass(name: string): ErrorConstructor {
  const found = (core as unknown as Record<string, unknown>)[name];
  assert.equal(typeof found, 'function', `${name} is not exported by @archinest/core`);
  return found as ErrorConstructor;
}

function input(world: ScenarioContext): unknown {
  return world.require<unknown>('input');
}

Given('the SQLSTATE {string}', function (this: ScenarioContext, code: string) {
  this.store('state', code);
});

Given('a {string} driver error with code {string} and message {string}', function (this: ScenarioContext, _family: string, code: string, message: string) {
  this.store('driver', driverError(message, { code }));
  this.store('input', failedQuery(this.require<Error>('driver')));
});

Given('a failed query with message {string} and no error code', function (this: ScenarioContext, message: string) {
  this.store('input', failedQuery(new Error(message)));
});

Given('a SQL Server driver error with number {int}', function (this: ScenarioContext, number: number) {
  const driver = driverError('mssql failure', { number, class: 14 });
  this.store('driver', driver);
  this.store('input', failedQuery(driver));
});

Given('an adapted driver error whose cause has SQLSTATE {string}', function (this: ScenarioContext, code: string) {
  const driver = driverError('adapted failure', { code });
  this.store('driver', driver);
  this.store('input', failedQuery(driver));
});

Given('a TypeORM query failure without a driver error', function (this: ScenarioContext) {
  this.store('input', Object.assign(failedQuery(new Error('wrapped')), { driverError: undefined }));
});

Given('a bare network error with code {string}', function (this: ScenarioContext, code: string) {
  this.store('input', driverError('socket failure', { code }));
});

Given('a plain exception with message {string}', function (this: ScenarioContext, message: string) {
  this.store('input', new Error(message));
});

Given('a TypeORM entity not found error', function (this: ScenarioContext) {
  this.store('input', new EntityNotFoundError('User', { id: 1 }));
});

Given('a domain error {word}', function (this: ScenarioContext, name: string) {
  this.store('input', new (errorClass(name))());
});

Given('the driver error names the constraint {string} on the table {string}', function (this: ScenarioContext, constraint: string, table: string) {
  Object.assign(this.require<Error>('driver'), { constraint, table });
});

Given('the {word} type', function (this: ScenarioContext, name: string) {
  this.store('error', new (errorClass(name))());
});

When('the SQLSTATE is classified', function (this: ScenarioContext) {
  this.store('classified', classifySqlState(this.require<string>('state')));
});

When('the driver error is classified', function (this: ScenarioContext) {
  this.store('error', mapTypeOrmError(input(this)));
});

When('the error is tested with isDatabaseError', function (this: ScenarioContext) {
  this.store('tested', isDatabaseError(input(this)));
});

Then('the SQLSTATE class should be {string}', function (this: ScenarioContext, name: string) {
  const classified = this.get<new () => BaseError>('classified');
  assert.equal(classified === undefined ? 'none' : classified.name, name);
});

Then('the domain error should be {string}', function (this: ScenarioContext, name: string) {
  const error = this.require<unknown>('error');
  assert.ok(error instanceof BaseError, 'the mapper did not return a domain error');
  assert.equal(error.constructor.name, name);
});

Then('the mapper should return the same error', function (this: ScenarioContext) {
  assert.equal(this.require<unknown>('error'), input(this));
});

Then('the original driver error should be its cause', function (this: ScenarioContext) {
  assert.equal(this.require<BaseError>('error').cause, input(this));
});

Then('the error message should be the default message of {word}', function (this: ScenarioContext, name: string) {
  assert.equal(this.require<BaseError>('error').message, (errorClass(name) as unknown as { defaultMessage: string }).defaultMessage);
});

Then('the error details should name the constraint {string} and the table {string}', function (this: ScenarioContext, constraint: string, table: string) {
  const details = this.require<BaseError>('error').details;
  assert.equal(details?.['constraint'], constraint);
  assert.equal(details?.['table'], table);
});

Then('the error should carry no details', function (this: ScenarioContext) {
  assert.equal(this.require<BaseError>('error').details, undefined);
});

Then('the database error test should be {word}', function (this: ScenarioContext, outcome: string) {
  assert.equal(this.require<boolean>('tested'), outcome === 'true');
});

Then('it should be a subclass of {word}', function (this: ScenarioContext, name: string) {
  assert.ok(this.require<BaseError>('error') instanceof errorClass(name));
});

Then('its retryable flag should be {word}', function (this: ScenarioContext, expected: string) {
  assert.equal(this.require<BaseError>('error').retryable, expected === 'true');
});

Then('its HTTP status should be {int} and its gRPC status should be {int}', function (this: ScenarioContext, http: number, grpc: number) {
  const error = this.require<BaseError>('error');
  assert.equal(error.httpStatus, http);
  assert.equal(error.grpcStatus, grpc);
});

function prismaError(name: string, fields: Record<string, unknown>): Error {
  return Object.assign(new Error('Invalid prisma invocation: SELECT secret FROM "Account"'), { name, ...fields });
}

Given('a Prisma {string} error with code {string}', function (this: ScenarioContext, kind: string, code: string) {
  this.store('input', prismaError(kind, code === 'none' ? {} : { code }));
});

Given(
  'a Prisma {string} error with code {string} and the driver adapter SQLSTATE {string}',
  function (this: ScenarioContext, kind: string, code: string, state: string) {
    const meta = { driverAdapterError: { name: 'DriverAdapterError', cause: { originalCode: state, originalMessage: 'driver text' } } };
    this.store('input', prismaError(kind, { code, meta }));
  },
);

When('the Prisma error is mapped', function (this: ScenarioContext) {
  this.store('error', mapPrismaError(this.require<unknown>('input')));
});

When('the error is tested with isPrismaError', function (this: ScenarioContext) {
  this.store('tested', isPrismaError(this.require<unknown>('input')));
});

Then('the original Prisma error should be its cause', function (this: ScenarioContext) {
  assert.equal(this.require<BaseError>('error').cause, this.require<unknown>('input'));
});

Then('the Prisma error test should be {word}', function (this: ScenarioContext, outcome: string) {
  assert.equal(this.require<boolean>('tested'), outcome === 'true');
});
