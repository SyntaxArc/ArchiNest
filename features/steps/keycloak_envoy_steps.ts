import assert from 'node:assert/strict';
import { request } from 'node:http';
import { Given, Then, When } from '@cucumber/cucumber';
import { ContainerManager, KeycloakTestContainer } from '../test_containers.js';
import { captureError } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';
import { realmAdministratorOf } from './keycloak_realms_extra_steps.js';

const HOSTS: Readonly<Record<string, string>> = {
  public: new URL(KeycloakTestContainer.publicUrl).host,
  admin: new URL(KeycloakTestContainer.adminUrl).host,
};

interface GatewayReply {
  status: number;
  body: string;
}

function hostOf(label: string): string {
  const host = HOSTS[label];
  assert.ok(host !== undefined, `unknown host ${label}`);
  return host;
}

function send(path: string, label: string, form?: URLSearchParams): Promise<GatewayReply> {
  const url = new URL(path, ContainerManager.get('envoy').url);
  const payload = form?.toString();
  const headers: Record<string, string> = { host: hostOf(label) };
  if (payload !== undefined) headers['content-type'] = 'application/x-www-form-urlencoded';
  return new Promise((resolve, reject) => {
    const outgoing = request(url, { method: payload === undefined ? 'GET' : 'POST', headers }, (incoming) => {
      let body = '';
      incoming.setEncoding('utf8');
      incoming.on('data', (chunk: string) => (body += chunk));
      incoming.on('end', () => resolve({ status: incoming.statusCode ?? 0, body }));
    });
    outgoing.on('error', reject);
    outgoing.end(payload);
  });
}

function replyOf(world: ScenarioContext): GatewayReply {
  return world.require<GatewayReply>('kc.gateway');
}

Given('the Keycloak realms {string} and {string} exist', async function (this: ScenarioContext, first: string, second: string) {
  const { realms } = realmAdministratorOf(this);
  for (const realm of [first, second]) {
    await realms.create({ realm, enabled: true });
    this.onCleanup(async () => {
      await captureError(() => realms.delete(realm));
    });
  }
});

When('I request {string} on the {string} host', async function (this: ScenarioContext, path: string, label: string) {
  this.store('kc.gateway', await send(path, label));
});

When('I request the first resource linked from the response on the {string} host', async function (this: ScenarioContext, label: string) {
  const match = /(?:src|href)="[^"]*?(\/resources\/[^"]+\.(?:js|css))"/.exec(replyOf(this).body);
  assert.ok(match?.[1] !== undefined, 'the response links no resource');
  this.store('kc.gateway', await send(match[1], label));
});

When('I request an admin token for the {string} realm on the {string} host', async function (this: ScenarioContext, realm: string, label: string) {
  const form = new URLSearchParams({
    grant_type: 'password',
    client_id: 'admin-cli',
    username: KeycloakTestContainer.adminUser,
    password: KeycloakTestContainer.adminPassword,
  });
  this.store('kc.gateway', await send(`/realms/${realm}/protocol/openid-connect/token`, label, form));
});

Then('the response status is {int}', function (this: ScenarioContext, status: number) {
  assert.equal(replyOf(this).status, status, replyOf(this).body);
});

Then('the response access token is {word}', function (this: ScenarioContext, presence: string) {
  const { body } = replyOf(this);
  const present = body.startsWith('{') && typeof (JSON.parse(body) as Record<string, unknown>)['access_token'] === 'string';
  assert.equal(present, presence === 'present', body);
});

Then('the response body contains the {word} host', function (this: ScenarioContext, label: string) {
  assert.ok(replyOf(this).body.includes(`https://${hostOf(label)}`), replyOf(this).body);
});

Then('the response body does not contain the {word} host', function (this: ScenarioContext, label: string) {
  assert.ok(!replyOf(this).body.includes(`https://${hostOf(label)}`), replyOf(this).body);
});

Then('the {string} realm issuer on the {string} host is the {word} host', async function (this: ScenarioContext, realm: string, label: string, expected: string) {
  const reply = await send(`/realms/${realm}/.well-known/openid-configuration`, label);
  assert.equal(reply.status, 200, reply.body);
  assert.equal((JSON.parse(reply.body) as { issuer?: string }).issuer, `https://${hostOf(expected)}/realms/${realm}`);
});
