import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { BaseError } from '@archinest/core';
import { isPrismaError, mapPrismaError } from '@archinest/postgres-prisma';
import type { ScenarioContext } from '../scenario_context.js';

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
