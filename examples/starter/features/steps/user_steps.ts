import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { TypeOrmAdapterPort } from '@archinest/postgres-typeorm';
import { RedisPort } from '@archinest/redis';
import { app } from '../environment.js';
import type { ScenarioContext } from '../scenario_context.js';

Given('a registered user {string}', async function (this: ScenarioContext, username: string) {
  await this.send('POST', '/v1/users', { username, email: `${username}@example.com` });
  assert.equal(this.status, 201);
  this.userUuid = String(this.body['uuid']);
});

When(
  'I register a user with username {string} and email {string}',
  async function (this: ScenarioContext, username: string, email: string) {
    await this.send('POST', '/v1/users', { username, email });
  },
);

When('I read that user', async function (this: ScenarioContext) {
  await this.send('GET', `/v1/users/${this.userUuid}`);
});

When('I read the user {string}', async function (this: ScenarioContext, uuid: string) {
  await this.send('GET', `/v1/users/${uuid}`);
});

When('the users table is emptied', async function () {
  await app.get(TypeOrmAdapterPort).execute('TRUNCATE TABLE users');
});

When('I search users with username {string}', async function (this: ScenarioContext, username: string) {
  await this.send('GET', `/v1/users?username=${username}`);
});

Then('the response has username {string}', function (this: ScenarioContext, username: string) {
  assert.equal(this.body['username'], username);
});

Then('that user is cached', async function (this: ScenarioContext) {
  assert.notEqual(await app.get(RedisPort).get(`user:${this.userUuid}`), null);
});

Then('the search returns {int} user(s)', function (this: ScenarioContext, count: number) {
  assert.equal((this.body['users'] as unknown[]).length, count);
});

Then('the first user found is {string}', function (this: ScenarioContext, username: string) {
  assert.equal((this.body['users'] as { username: string }[])[0]?.username, username);
});
