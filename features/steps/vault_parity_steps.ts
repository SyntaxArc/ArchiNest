import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { NotFoundError, VaultConfigSection } from '@archinest/core';
import { VaultAdapter } from '@archinest/vault';
import { Given, Then, When } from '@cucumber/cucumber';
import type { ScenarioContext } from '../scenario_context.js';
import { captureError } from '../test_helpers.js';

async function serve(world: ScenarioContext, listener: RequestListener): Promise<string> {
  const server = createServer(listener);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  world.onCleanup(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function connectTo(world: ScenarioContext, address: string): Promise<void> {
  const config = new VaultConfigSection();
  config.ADDR = address;
  config.TOKEN = 'stub-token';
  const adapter = new VaultAdapter(config);
  await adapter.connect();
  world.onCleanup(() => adapter.close());
  world.store('vault-adapter', adapter);
}

const adapterOf = (world: ScenarioContext): VaultAdapter => world.require<VaultAdapter>('vault-adapter');

Given('a Vault adapter pointed at a standby that redirects to the active node', async function (this: ScenarioContext) {
  const active = await serve(this, (request, response) => {
    const secret = request.url === '/v1/secret/data/app/redirected' ? { data: { password: 's3cret' } } : {};
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: secret }));
  });
  const standby = await serve(this, (request, response) => {
    response.writeHead(307, { location: `${active}${request.url ?? ''}` }).end();
  });
  await connectTo(this, standby);
});

When('I read Vault secret {string} through the standby', async function (this: ScenarioContext, path: string) {
  this.store('vault-redirected', await adapterOf(this).readSecret(path));
});

Then('the standby read should return key {string} with value {string}', function (this: ScenarioContext, key: string, value: string) {
  assert.equal(this.require<Record<string, unknown>>('vault-redirected')[key], value);
});

Given('a Vault adapter pointed at a server without the database role', async function (this: ScenarioContext) {
  const address = await serve(this, (request, response) => {
    const status = request.url?.startsWith('/v1/database/') === true ? 404 : 200;
    response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ data: {}, errors: [] }));
  });
  await connectTo(this, address);
});

When('I ask for database credentials of the missing role', async function (this: ScenarioContext) {
  this.store('vault-error', await captureError(() => adapterOf(this).getDynamicCredentials('database', 'missing')));
});

Then('the Vault not found error should name the resource type {string}', function (this: ScenarioContext, resourceType: string) {
  const error = this.require<NotFoundError>('vault-error');
  assert.ok(error instanceof NotFoundError, String(error));
  assert.equal(error.details?.['resourceType'], resourceType);
});
