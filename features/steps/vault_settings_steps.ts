import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Given, Then, When } from '@cucumber/cucumber';
import {
  BaseConfig,
  buildConfig,
  configTemplate,
  ConfigurationError,
  EnvironmentType,
  environmentLogLevel,
  isDevEnvironment,
  isLocalEnvironment,
  isProductionEnvironment,
  isTestEnvironment,
  LogLevel,
  createVaultClient,
  loadVaultSecrets,
  vaultConfigFromEnv,
  withVaultSecrets,
} from '@archinest/core';
import type { VaultClient } from '@archinest/core';
import { ContainerManager, VaultTestContainer } from '../test_containers.js';
import { captureError } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';

class VaultTestConfig extends BaseConfig {}

interface FakeVault {
  url: string;
  requests: string[];
  secrets: Map<string, Record<string, string>>;
}

const ROOT_TOKEN = 'fake-root-token';
const LOGIN_TOKEN = 'fake-login-token';

async function readBody(request: IncomingMessage): Promise<Record<string, string>> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return chunks.length === 0 ? {} : (JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, string>);
}

async function answer(vault: FakeVault, request: IncomingMessage, response: ServerResponse): Promise<void> {
  const path = request.url ?? '';
  const body = await readBody(request);
  vault.requests.push(`${request.method} ${path}`);
  const reply = (status: number, payload: object): void => {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(payload));
  };
  const isAppRole = path === '/v1/auth/approle/login' && body['role_id'] === 'role' && body['secret_id'] === 'secret';
  const isUserpass = path === '/v1/auth/userpass/login/tester' && body['password'] === 'password';
  if (isAppRole || isUserpass) {
    reply(200, { auth: { client_token: LOGIN_TOKEN } });
    return;
  }
  const token = request.headers['x-vault-token'];
  if (token !== ROOT_TOKEN && token !== LOGIN_TOKEN) {
    reply(403, { errors: ['permission denied'] });
    return;
  }
  if (path === '/v1/auth/token/lookup-self') {
    reply(200, { data: {} });
    return;
  }
  const data = vault.secrets.get(path.replace('/v1/secret/data/', ''));
  if (data === undefined) reply(404, { errors: [] });
  else reply(200, { data: { data } });
}

async function fakeVault(world: ScenarioContext): Promise<FakeVault> {
  const vault: FakeVault = { url: '', requests: [], secrets: new Map() };
  const server = createServer((request, response) => {
    void answer(vault, request, response);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  vault.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  world.onCleanup(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  world.store('vault', vault);
  world.store('vault-env', {
    VAULT__ENABLED: 'true',
    VAULT__ADDR: vault.url,
    VAULT__TOKEN: ROOT_TOKEN,
    VAULT__SECRET_PATHS: '["myapp/config"]',
  });
  return vault;
}

function vaultEnv(world: ScenarioContext): Record<string, string> {
  return world.require<Record<string, string>>('vault-env');
}

function containerEnv(path: string): Record<string, string> {
  return {
    VAULT__ENABLED: 'true',
    VAULT__ADDR: ContainerManager.get('vault').url,
    VAULT__TOKEN: VaultTestContainer.rootToken,
    VAULT__SECRET_PATHS: path,
  };
}

async function adminClient(world: ScenarioContext): Promise<VaultClient> {
  const client = await createVaultClient(vaultConfigFromEnv(containerEnv('myapp/config')));
  world.onCleanup(() => client.close());
  return client;
}

async function initialize(world: ScenarioContext, extra: Record<string, string>): Promise<void> {
  const env = { ...process.env, ...extra };
  const error = await captureError(async () => {
    world.store('vault-config', buildConfig(VaultTestConfig, await withVaultSecrets(env)));
  });
  world.store('vault-error', error);
}

Given(
  'a running Vault instance with a KV v2 secret at {string} containing {string}',
  async function (this: ScenarioContext, path: string, pair: string) {
    const separator = pair.indexOf('=');
    const client = await adminClient(this);
    await client.request('POST', `secret/data/${path}`, { data: { [pair.slice(0, separator)]: pair.slice(separator + 1) } });
    this.store('vault-env', containerEnv(path));
  },
);

Given('a running Vault instance with an invalid token', function (this: ScenarioContext) {
  this.store('vault-env', { ...containerEnv('myapp/config'), VAULT__TOKEN: 'invalid-token-for-test' });
});

Given('Vault is not enabled', async function (this: ScenarioContext) {
  await fakeVault(this);
  this.store('vault-env', { ...vaultEnv(this), VAULT__ENABLED: 'false' });
});

When('BaseConfig is initialized with Vault enabled', async function (this: ScenarioContext) {
  await initialize(this, vaultEnv(this));
});

When('BaseConfig is initialized', async function (this: ScenarioContext) {
  await initialize(this, vaultEnv(this));
});

Then('the REDIS.PASSWORD should be {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(this.get('vault-error'), undefined);
  assert.equal(this.require<VaultTestConfig>('vault-config').REDIS.PASSWORD, expected);
});

Then('no Vault connection should be attempted', function (this: ScenarioContext) {
  assert.equal(this.get('vault-error'), undefined);
  assert.deepEqual(this.require<FakeVault>('vault').requests, []);
});

Then('a ConfigurationError should be raised', function (this: ScenarioContext) {
  assert.ok(this.get('vault-error') instanceof ConfigurationError);
});

Then('the error should mention {string}', function (this: ScenarioContext, fragment: string) {
  const error = this.require<ConfigurationError>('vault-error');
  assert.ok(String(error.details?.['reason']).includes(fragment), String(error.details?.['reason']));
});

const PROBLEMS: Record<string, Record<string, string>> = {
  'no token is set': {},
  'the token file cannot be read': { VAULT__TOKEN_FILE: '/nonexistent/vault-token' },
  'no role id is set': {},
  'no secret id is set': { VAULT__APPROLE__ROLE_ID: 'role' },
  'no username is set': {},
  'no password is set': { VAULT__USERNAME: 'user' },
  'no role is set': {},
  'no jwt is set': { VAULT__JWT_AUTH__ROLE: 'role', VAULT__AZURE__ROLE: 'role', VAULT__GCP__ROLE: 'role' },
  'no access key is set': {},
  'no github token is set': {},
  'no address is set': { VAULT__ADDR: '', VAULT__TOKEN: 't' },
  'only a client certificate is set': { VAULT__TOKEN: 't', VAULT__TLS__CLIENT_CERT_PATH: 'client.pem' },
};

When(
  /^a Vault client is built for (token|approle|userpass|kubernetes|jwt|aws|azure|gcp|github) auth when (.+)$/,
  async function (this: ScenarioContext, method: string, problem: string) {
    const env = {
      VAULT__ENABLED: 'true',
      VAULT__ADDR: 'http://127.0.0.1:1',
      VAULT__AUTH_METHOD: method,
      VAULT__SECRET_PATHS: 'app',
      ...PROBLEMS[problem],
    };
    this.store('vault-error', await captureError(async () => loadVaultSecrets(env)));
  },
);

Given(/^Vault accepts (token file|approle|userpass) logins for a test identity$/, async function (this: ScenarioContext, method: string) {
  const vault = await fakeVault(this);
  vault.secrets.set('myapp/config', { APP__NAME: 'from-vault' });
  const directory = await mkdtemp(join(tmpdir(), 'archinest-vault-'));
  this.onCleanup(() => rm(directory, { recursive: true, force: true }));
  const tokenFile = join(directory, 'token');
  await writeFile(tokenFile, `${ROOT_TOKEN}\n`);
  const identities: Record<string, Record<string, string>> = {
    'token file': { VAULT__TOKEN: '', VAULT__TOKEN_FILE: tokenFile },
    approle: { VAULT__AUTH_METHOD: 'approle', VAULT__APPROLE__ROLE_ID: 'role', VAULT__APPROLE__SECRET_ID: 'secret' },
    userpass: { VAULT__AUTH_METHOD: 'userpass', VAULT__USERNAME: 'tester', VAULT__PASSWORD: 'password' },
  };
  this.store('vault-env', { ...vaultEnv(this), ...(method === 'token file' ? {} : { VAULT__TOKEN: '' }), ...identities[method] });
});

When('a Vault client is built for the test identity', async function (this: ScenarioContext) {
  await initialize(this, vaultEnv(this));
});

Then('the Vault client should be authenticated', function (this: ScenarioContext) {
  assert.equal(this.get('vault-error'), undefined);
  assert.equal(this.require<VaultTestConfig>('vault-config').APP.NAME, 'from-vault');
});

const ENVIRONMENTS: Record<string, EnvironmentType> = {
  PRODUCTION: EnvironmentType.Production,
  BETA: EnvironmentType.Beta,
  ALPHA: EnvironmentType.Alpha,
  TEST: EnvironmentType.Test,
  DEV: EnvironmentType.Development,
  LOCAL: EnvironmentType.Local,
};

const LEVELS: Record<string, LogLevel> = { WARNING: LogLevel.Warn, INFO: LogLevel.Info, DEBUG: LogLevel.Debug };

When('the environment type {word} is inspected', function (this: ScenarioContext, name: string) {
  this.store('environment', ENVIRONMENTS[name]);
});

Then(
  /^it should be production (True|False), test (True|False), dev (True|False), local (True|False) and log at (\w+)$/,
  function (this: ScenarioContext, production: string, test: string, dev: string, local: string, level: string) {
    const environment = this.require<EnvironmentType>('environment');
    assert.equal(isProductionEnvironment(environment), production === 'True');
    assert.equal(isTestEnvironment(environment), test === 'True');
    assert.equal(isDevEnvironment(environment), dev === 'True');
    assert.equal(isLocalEnvironment(environment), local === 'True');
    assert.equal(environmentLogLevel(environment), LEVELS[level]);
  },
);

When('a configuration template is generated', function (this: ScenarioContext) {
  this.store('template', configTemplate(VaultTestConfig));
});

Then('the template should contain the line {string}', function (this: ScenarioContext, line: string) {
  assert.ok(this.require<string>('template').split('\n').includes(line));
});

Then('loading the template should give the default configuration', function (this: ScenarioContext) {
  const lines = this.require<string>('template').trim().split('\n');
  const env = Object.fromEntries(lines.map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
  assert.deepEqual(buildConfig(VaultTestConfig, env), buildConfig(VaultTestConfig, {}));
});
