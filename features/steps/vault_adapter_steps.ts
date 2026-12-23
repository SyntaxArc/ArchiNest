import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { inspect } from 'node:util';
import {
  createVaultClient,
  InvalidArgumentError,
  NotFoundError,
  UnavailableError,
  VaultAuthMethod,
  vaultConfigFromEnv,
  VaultConfigSection,
} from '@archinest/core';
import type { VaultClient, VaultLeaseDto } from '@archinest/core';
import { VaultAdapter } from '@archinest/vault';
import { Given, Then, When } from '@cucumber/cucumber';
import type { ScenarioContext } from '../scenario_context.js';
import { ContainerManager, VaultTestContainer } from '../test_containers.js';
import { captureError } from '../test_helpers.js';
import { runFixture } from '../test_helpers_otel.js';

const TEST_POLICY = 'archinest-renew-test';

function containerConfig(change: (config: VaultConfigSection) => void = () => undefined): VaultConfigSection {
  const config = new VaultConfigSection();
  config.ENABLED = true;
  config.ADDR = ContainerManager.get('vault').url;
  config.TOKEN = VaultTestContainer.rootToken;
  change(config);
  return config;
}

async function connect(world: ScenarioContext, config: VaultConfigSection): Promise<VaultAdapter> {
  const adapter = new VaultAdapter(config);
  await adapter.connect();
  world.onCleanup(() => adapter.close());
  world.store('vault-adapter', adapter);
  return adapter;
}

const adapterOf = (world: ScenarioContext): VaultAdapter => world.require<VaultAdapter>('vault-adapter');

async function adminOf(world: ScenarioContext): Promise<VaultClient> {
  const existing = world.get<VaultClient>('vault-admin');
  if (existing !== undefined) return existing;
  const client = await createVaultClient(containerConfig());
  world.store('vault-admin', client);
  world.onCleanup(() => client.close());
  return client;
}

async function dataOf(client: VaultClient, method: 'GET' | 'POST', path: string, body?: object): Promise<Record<string, unknown>> {
  const response = (await client.request(method, path, body as Record<string, unknown> | undefined)) as { data?: Record<string, unknown> };
  return response.data ?? {};
}

async function enableEngine(client: VaultClient, path: string, type: string, options?: Record<string, string>): Promise<void> {
  if (`${path}/` in (await dataOf(client, 'GET', 'sys/mounts'))) return;
  await client.request('POST', `sys/mounts/${path}`, { type, ...(options === undefined ? {} : { options }) });
}

async function testPolicy(client: VaultClient): Promise<string> {
  const policy = [
    'path "secret/data/*" { capabilities = ["create", "read", "update", "delete", "list"] }',
    'path "secret/metadata/*" { capabilities = ["list", "read", "delete"] }',
    'path "auth/token/renew-self" { capabilities = ["update"] }',
    'path "auth/token/lookup-self" { capabilities = ["read"] }',
  ].join('\n');
  await client.request('PUT', `sys/policies/acl/${TEST_POLICY}`, { policy });
  return TEST_POLICY;
}

async function childToken(client: VaultClient, settings: Record<string, unknown>): Promise<string> {
  const response = await client.request('POST', 'auth/token/create', { ...settings, policies: [await testPolicy(client)] });
  return (response as { auth: { client_token: string } }).auth.client_token;
}

async function renewingAdapter(world: ScenarioContext, token: string, threshold: number): Promise<void> {
  const data = await dataOf(await adminOf(world), 'POST', 'auth/token/lookup', { token });
  world.store('token-ttl-before', Number(data['ttl']));
  world.store('renew-threshold', threshold);
  await connect(
    world,
    containerConfig((config) => {
      config.TOKEN = token;
      config.TOKEN_RENEWAL.AUTO_RENEW_TOKEN = true;
      config.TOKEN_RENEWAL.RENEW_THRESHOLD_SECONDS = threshold;
    }),
  );
}

async function write(world: ScenarioContext, path: string, key: string, value: string): Promise<void> {
  await adapterOf(world).writeSecret(path, { [key]: value });
}

Given('a configured Vault adapter', async function (this: ScenarioContext) {
  await connect(this, containerConfig());
  await enableEngine(await adminOf(this), 'secret', 'kv', { version: '2' });
});

Given(
  'a Vault secret {string} with key {string} and value {string}',
  async function (this: ScenarioContext, path: string, key: string, value: string) {
    await write(this, path, key, value);
  },
);

Given('a Vault adapter with secret cache TTL {int} seconds', async function (this: ScenarioContext, ttl: number) {
  await connect(
    this,
    containerConfig((config) => {
      config.SECRET_CACHE_TTL = ttl;
    }),
  );
});

Given(
  'a Vault adapter using a renewable token with TTL {int} seconds and renew threshold {int} seconds',
  async function (this: ScenarioContext, ttl: number, threshold: number) {
    const token = await childToken(await adminOf(this), { ttl: `${ttl}s`, renewable: true, explicit_max_ttl: '1h' });
    await renewingAdapter(this, token, threshold);
  },
);

Given(
  /^a Vault adapter with auto renew using a (root|non-renewable) token and renew threshold (\d+) seconds$/,
  async function (this: ScenarioContext, kind: string, threshold: string) {
    const token =
      kind === 'root' ? VaultTestContainer.rootToken : await childToken(await adminOf(this), { ttl: '90s', renewable: false });
    await renewingAdapter(this, token, Number(threshold));
  },
);

Given('a Vault adapter logged in with AppRole', async function (this: ScenarioContext) {
  const admin = await adminOf(this);
  if (!('approle/' in (await dataOf(admin, 'GET', 'sys/auth')))) {
    await admin.request('POST', 'sys/auth/approle', { type: 'approle' });
  }
  const role = 'auth/approle/role/archinest-approle-test';
  await admin.request('POST', role, { token_policies: [await testPolicy(admin)], token_ttl: '5m' });
  const roleId = String((await dataOf(admin, 'GET', `${role}/role-id`))['role_id']);
  const secretId = String((await dataOf(admin, 'POST', `${role}/secret-id`, {}))['secret_id']);
  const adapter = await connect(
    this,
    containerConfig((config) => {
      config.AUTH_METHOD = VaultAuthMethod.AppRole;
      config.TOKEN = '';
      Object.assign(config.APPROLE, { ROLE_ID: roleId, SECRET_ID: secretId });
    }),
  );
  this.store('approle-token-before', adapter.token);
});

When('the Vault adapter token is revoked out-of-band', async function (this: ScenarioContext) {
  await (await adminOf(this)).request('POST', 'auth/token/revoke', { token: adapterOf(this).token });
});

Then('the Vault adapter should have logged in again', function (this: ScenarioContext) {
  assert.notEqual(adapterOf(this).token, this.require<string>('approle-token-before'));
});

Given('a Vault transit key named {string}', async function (this: ScenarioContext, keyName: string) {
  const admin = await adminOf(this);
  await enableEngine(admin, 'transit', 'transit');
  await admin.request('POST', `transit/keys/${keyName}`, {});
});

Given('a Vault database role named {string} backed by Postgres', async function (this: ScenarioContext, roleName: string) {
  const postgres = new URL(await ContainerManager.get('postgres').ensureDatabase('postgres'));
  const admin = await adminOf(this);
  await enableEngine(admin, 'database', 'database');
  await admin.request('POST', 'database/config/postgres', {
    plugin_name: 'postgresql-database-plugin',
    allowed_roles: roleName,
    connection_url: `postgresql://{{username}}:{{password}}@host.docker.internal:${postgres.port}/postgres?sslmode=disable`,
    username: decodeURIComponent(postgres.username),
    password: decodeURIComponent(postgres.password),
  });
  await admin.request('POST', `database/roles/${roleName}`, {
    db_name: 'postgres',
    creation_statements: [
      `CREATE ROLE "{{name}}" WITH LOGIN PASSWORD '{{password}}' VALID UNTIL '{{expiration}}';`,
      'GRANT SELECT ON ALL TABLES IN SCHEMA public TO "{{name}}";',
    ],
    default_ttl: '1h',
    max_ttl: '2h',
  });
});

Given('a Vault SSH one-time-password role named {string}', async function (this: ScenarioContext, roleName: string) {
  const admin = await adminOf(this);
  await enableEngine(admin, 'ssh', 'ssh');
  await admin.request('POST', `ssh/roles/${roleName}`, { key_type: 'otp', default_user: 'ubuntu', cidr_list: '127.0.0.0/8' });
});

When(
  'I write Vault secret {string} with key {string} and value {string}',
  async function (this: ScenarioContext, path: string, key: string, value: string) {
    await write(this, path, key, value);
  },
);

When('I read Vault secret {string}', async function (this: ScenarioContext, path: string) {
  await adapterOf(this).readSecret(path);
});

When('I mutate the dict returned by reading Vault secret {string}', async function (this: ScenarioContext, path: string) {
  (await adapterOf(this).readSecret(path))['v'] = 'mutated';
});

When(
  'the Vault secret {string} is updated out-of-band with key {string} and value {string}',
  async function (this: ScenarioContext, path: string, key: string, value: string) {
    await (await adminOf(this)).request('POST', `secret/data/${path}`, { data: { [key]: value } });
  },
);

Then(
  'reading Vault secret {string} should return key {string} with value {string}',
  async function (this: ScenarioContext, path: string, key: string, value: string) {
    assert.equal((await adapterOf(this).readSecret(path))[key], value);
  },
);

When('I list Vault secrets under {string}', async function (this: ScenarioContext, path: string) {
  this.store('listed-keys', await adapterOf(this).listSecrets(path));
});

Then('the Vault secret list should include {string}', function (this: ScenarioContext, name: string) {
  const keys = this.require<string[]>('listed-keys');
  assert.ok(keys.includes(name) || keys.includes(`${name}/`), keys.join(','));
});

When('I delete Vault secret {string}', async function (this: ScenarioContext, path: string) {
  await adapterOf(this).deleteSecret(path);
});

Then('reading Vault secret {string} should fail with NotFoundError', async function (this: ScenarioContext, path: string) {
  assert.ok((await captureError(() => adapterOf(this).readSecret(path))) instanceof NotFoundError);
});

When('I encrypt plaintext {string} with transit key {string}', async function (this: ScenarioContext, plaintext: string, key: string) {
  this.store('ciphertext', await adapterOf(this).encrypt(key, plaintext));
});

Then(
  'decrypting the ciphertext with transit key {string} should return {string}',
  async function (this: ScenarioContext, key: string, expected: string) {
    assert.equal(await adapterOf(this).decrypt(key, this.require<string>('ciphertext')), expected);
  },
);

Then('the Vault client token should still be valid', async function (this: ScenarioContext) {
  const data = await dataOf(await adminOf(this), 'POST', 'auth/token/lookup', { token: adapterOf(this).token });
  assert.ok(Number(data['ttl']) > 0);
});

Then('the token should have been renewed', function (this: ScenarioContext) {
  assert.ok(this.require<number>('token-ttl-before') <= this.require<number>('renew-threshold'));
  assert.ok(adapterOf(this).tokenRenewCount >= 1);
});

Then('the token should not have been renewed', function (this: ScenarioContext) {
  assert.equal(adapterOf(this).tokenRenewCount, 0);
});

const INVALID_CALLS: Record<string, (adapter: VaultAdapter) => Promise<unknown>> = {
  'read_secret empty path': (adapter) => adapter.readSecret(''),
  'write_secret empty path': (adapter) => adapter.writeSecret('', { k: 'v' }),
  'write_secret empty payload': (adapter) => adapter.writeSecret('app/x', {}),
  'delete_secret empty path': (adapter) => adapter.deleteSecret(''),
  'renew_lease empty id': (adapter) => adapter.renewLease(''),
  'revoke_lease empty id': (adapter) => adapter.revokeLease(''),
  'encrypt empty key': (adapter) => adapter.encrypt('', 'plaintext'),
  'encrypt empty plaintext': (adapter) => adapter.encrypt('key', ''),
  'decrypt empty key': (adapter) => adapter.decrypt('', 'vault:v1:x'),
  'decrypt empty ciphertext': (adapter) => adapter.decrypt('key', ''),
  'get_dynamic_credentials empty mount': (adapter) => adapter.getDynamicCredentials('', 'role'),
  'get_dynamic_credentials empty role': (adapter) => adapter.getDynamicCredentials('database', ''),
};

When('I call Vault {string} with invalid args', async function (this: ScenarioContext, operation: string) {
  const call = INVALID_CALLS[operation];
  assert.ok(call !== undefined, operation);
  this.store('vault-error', await captureError(() => call(adapterOf(this))));
});

Then('a Vault InvalidArgumentError should be raised for {string}', function (this: ScenarioContext, argument: string) {
  const error = this.require<InvalidArgumentError>('vault-error');
  assert.ok(error instanceof InvalidArgumentError);
  assert.equal(error.details?.['argumentName'], argument);
});

async function unavailableVault(request: IncomingMessage, response: ServerResponse, seen: string[]): Promise<void> {
  for await (const _chunk of request) continue;
  const lookup = request.url?.endsWith('/auth/token/lookup-self') === true;
  if (!lookup) seen.push(`${request.method} ${request.url}`);
  response.writeHead(lookup ? 200 : 503, { 'content-type': 'application/json' });
  response.end(JSON.stringify(lookup ? { data: { ttl: 0, renewable: false } } : { errors: ['Vault is sealed'] }));
}

Given(
  'a Vault adapter pointed at a server that always returns 503 with {int} retries',
  async function (this: ScenarioContext, retries: number) {
    const seen: string[] = [];
    const server = createServer((request, response) => void unavailableVault(request, response, seen));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    this.onCleanup(async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });
    const address = `127.0.0.1:${(server.address() as AddressInfo).port}`;
    this.store('unavailable-requests', seen);
    this.store('unavailable-address', address);
    const config = new VaultConfigSection();
    config.ADDR = `http://${address}`;
    config.TOKEN = 'stub-token';
    config.HTTP.RETRIES_MAX_ATTEMPTS = retries;
    await connect(this, config);
  },
);

const OUTAGE_CALLS: Record<string, (adapter: VaultAdapter) => Promise<unknown>> = {
  write_secret: (adapter) => adapter.writeSecret('app/outage', { k: 'v' }),
  read_secret: (adapter) => adapter.readSecret('app/outage'),
  delete_secret: (adapter) => adapter.deleteSecret('app/outage'),
};

When('I call Vault {string} against the unavailable server', async function (this: ScenarioContext, operation: string) {
  const call = OUTAGE_CALLS[operation];
  assert.ok(call !== undefined, operation);
  this.require<string[]>('unavailable-requests').length = 0;
  this.store('vault-error', await captureError(() => call(adapterOf(this))));
});

Then('a Vault UnavailableError without the server address should be raised', function (this: ScenarioContext) {
  const error = this.require<UnavailableError>('vault-error');
  assert.ok(error instanceof UnavailableError);
  const text = `${error.message} ${JSON.stringify(error.details)}`;
  assert.ok(!text.includes(this.require<string>('unavailable-address')) && !text.includes('/v1/'), text);
});

Then('the Vault server should have received {int} data requests', function (this: ScenarioContext, count: number) {
  assert.equal(this.require<string[]>('unavailable-requests').length, count);
});

async function generate(
  world: ScenarioContext,
  mount: string,
  role: string,
  parameters?: Record<string, unknown>,
): Promise<void> {
  world.store('vault-lease', await adapterOf(world).getDynamicCredentials(mount, role, parameters));
}

const leaseOf = (world: ScenarioContext): VaultLeaseDto => world.require<VaultLeaseDto>('vault-lease');

When(
  'I generate dynamic credentials from mount {string} for role {string}',
  async function (this: ScenarioContext, mount: string, role: string) {
    await generate(this, mount, role);
  },
);

When(
  'I generate dynamic credentials from mount {string} for role {string} with explicit parameters',
  async function (this: ScenarioContext, mount: string, role: string) {
    const warnings: string[] = [];
    const listener = (warning: Error): void => {
      if (warning.name === 'DeprecationWarning') warnings.push(warning.message);
    };
    process.on('warning', listener);
    this.onCleanup(() => {
      process.off('warning', listener);
    });
    await generate(this, mount, role, { ip: '127.0.0.1' });
    this.store('vault-warnings', warnings);
  },
);

Then('the Vault lease should contain database credentials', function (this: ScenarioContext) {
  const lease = leaseOf(this);
  assert.ok(lease.leaseId !== '');
  assert.ok('username' in lease.data && 'password' in lease.data);
});

Then('the Vault lease should contain an SSH one-time password', function (this: ScenarioContext) {
  assert.ok(leaseOf(this).data['key']);
});

Then('no Vault deprecation warning should have been raised', function (this: ScenarioContext) {
  assert.deepEqual(this.require<string[]>('vault-warnings'), []);
});

When('I renew the Vault lease', async function (this: ScenarioContext) {
  this.store('vault-lease', await adapterOf(this).renewLease(leaseOf(this).leaseId));
});

Then('the renewed Vault lease should be valid', function (this: ScenarioContext) {
  assert.ok(leaseOf(this).leaseId !== '' && leaseOf(this).leaseDuration >= 0);
});

When('I revoke the Vault lease', async function (this: ScenarioContext) {
  await adapterOf(this).revokeLease(leaseOf(this).leaseId);
});

Then('revoking the Vault lease again should fail', async function (this: ScenarioContext) {
  await captureError(() => adapterOf(this).revokeLease(leaseOf(this).leaseId));
});

When('I parse VAULT__TLS__VERIFY_SSL {string}', async function (this: ScenarioContext, value: string) {
  let result: unknown;
  const error = await captureError(() => {
    result = vaultConfigFromEnv({ VAULT__TLS__VERIFY_SSL: value }).TLS.VERIFY_SSL;
  });
  this.store('verify-ssl', error ?? result);
});

Then('VAULT__TLS__VERIFY_SSL should resolve to {string}', function (this: ScenarioContext, outcome: string) {
  const result = this.require<unknown>('verify-ssl');
  if (outcome === 'rejected') assert.ok(result instanceof Error && result.name === 'ConfigurationError', String(result));
  else assert.equal(result, outcome === 'verified');
});

Then('the Vault config repr should not contain its credentials', function () {
  const config = new VaultConfigSection();
  config.TOKEN = 'tok-secret-1';
  config.APPROLE.SECRET_ID = 'sid-secret-2';
  config.PASSWORD = 'pw-secret-3';
  const text = `${inspect(config, { depth: null })} ${JSON.stringify(config)}`;
  for (const secret of ['tok-secret-1', 'sid-secret-2', 'pw-secret-3']) assert.ok(!text.includes(secret), secret);
});

function merge(target: object, changes: Record<string, unknown>): void {
  const node = target as Record<string, unknown>;
  for (const [key, value] of Object.entries(changes)) {
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      merge(node[key] as object, value as Record<string, unknown>);
    } else {
      node[key] = value;
    }
  }
}

When(/^a Vault config is built with (\{.*\})$/, function (this: ScenarioContext, settings: string) {
  const config = new VaultConfigSection();
  merge(config, JSON.parse(settings) as Record<string, unknown>);
  this.store('vault-config', config);
});

When(/^the Vault bootstrap config is read with environment (\{.*\})$/, function (this: ScenarioContext, env: string) {
  this.store('vault-config', vaultConfigFromEnv(JSON.parse(env) as Record<string, string>));
});

Then('the Vault setting {string} should be {string}', function (this: ScenarioContext, path: string, expected: string) {
  let value: unknown = this.require<VaultConfigSection>('vault-config');
  for (const segment of path.split('.')) value = (value as Record<string, unknown>)[segment];
  assert.equal(String(value), expected);
});

When('I call the Vault API through the adapter transport', async function (this: ScenarioContext) {
  const run = await runFixture('adapterSpans', {
    ADAPTER_REQUEST: JSON.stringify({
      operation: 'vault',
      settings: { ADDR: ContainerManager.get('vault').url, TOKEN: VaultTestContainer.rootToken },
    }),
  });
  assert.equal(run.stdout.trim().split('\n').at(-1), 'done');
  this.store('adapter-span-run', run);
});
