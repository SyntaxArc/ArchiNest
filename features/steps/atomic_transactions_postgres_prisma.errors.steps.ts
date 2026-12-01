import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { buildPostgresUrl } from '@archinest/postgres-prisma';
import { PostgresConfigSection } from '@archinest/core';
import { captureError } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';
import { prisma } from './atomic_transactions_postgres_prisma.steps.js';

When('the runner executes a duplicate insert', async function (this: ScenarioContext) {
  const { runner, repository } = prisma(this);
  const existing = this.require<{ email: string }>('account');
  this.store('error', await captureError(() => runner.run(() => repository.addAccount(existing.email, 2))));
});

When('a missing account is updated through the runner', async function (this: ScenarioContext) {
  const { runner, repository } = prisma(this);
  this.store(
    'error',
    await captureError(() =>
      runner.run(() => repository.client.account.update({ where: { uuid: 'missing' }, data: { rank: 1 } })),
    ),
  );
});

When('an invalid cast is run through the runner', async function (this: ScenarioContext) {
  const { runner, repository } = prisma(this);
  this.store('error', await captureError(() => runner.run(() => repository.client.$queryRawUnsafe(`SELECT 'abc'::int`))));
});

When('the runner executes work that throws a plain error', async function (this: ScenarioContext) {
  const { runner } = prisma(this);
  this.store(
    'error',
    await captureError(() =>
      runner.run(() => {
        throw new Error('plain failure');
      }),
    ),
  );
});

When(
  'the Postgres url is built for user {string} with password {string} on database {string}',
  function (this: ScenarioContext, user: string, password: string, database: string) {
    const section = Object.assign(new PostgresConfigSection(), {
      HOST: 'db.local',
      USERNAME: user,
      PASSWORD: password,
      DATABASE: database,
    });
    this.store('postgres-url', buildPostgresUrl(section));
  },
);

Then('the Postgres url should be {string}', function (this: ScenarioContext, url: string) {
  assert.equal(this.require<string>('postgres-url'), url);
});
