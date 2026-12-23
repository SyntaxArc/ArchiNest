import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Given, Then, When } from '@cucumber/cucumber';
import { OtlpReceiver, spanAttribute, spansOf } from '../../packages/observability/test/support/receiver.js';
import { FakeKeycloakServer } from '../test_servers.js';
import type { ScenarioContext } from '../scenario_context.js';
import { keycloakUrl } from './keycloak_adapter_steps.js';

const run = promisify(execFile);
const PROBE = fileURLToPath(new URL('../fixtures/keycloak-span-probe.mjs', import.meta.url));
const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const CLIENT_SPAN = 3;

Given('adapter spans are exported over OTLP', async function (this: ScenarioContext) {
  const receiver = new OtlpReceiver();
  await receiver.start();
  this.onCleanup(() => receiver.stop());
  this.store('kc.receiver', receiver);
});

Given('the span probe targets the Keycloak container', function (this: ScenarioContext) {
  this.store('kc.probeUrl', keycloakUrl('direct'));
});

Given('the span probe targets the Keycloak container via {word}', function (this: ScenarioContext, via: string) {
  this.store('kc.probeUrl', keycloakUrl(via));
});

Given('the span probe targets a stand-in Keycloak server', async function (this: ScenarioContext) {
  const server = new FakeKeycloakServer();
  server.on('POST', '/realms/archinest/protocol/openid-connect/token', {
    body: { access_token: 'probe-token', token_type: 'Bearer', expires_in: 300 },
  });
  server.on('GET', '/admin/realms/archinest', { body: { realm: 'archinest' } });
  await server.start();
  this.onCleanup(() => server.stop());
  this.store('kc.probeUrl', server.url);
});

When('an application process reads the realm through the Keycloak adapter', async function (this: ScenarioContext) {
  const { stdout } = await run(process.execPath, [PROBE], {
    cwd: ROOT,
    timeout: 90_000,
    env: {
      PATH: process.env['PATH'] ?? '',
      PROBE_KEYCLOAK_URL: this.require<string>('kc.probeUrl'),
      OTEL__IS_ENABLED: 'true',
      OTEL__SERVICE_NAME: 'keycloak-span-probe',
      OTEL__PROTOCOL: 'http/json',
      OTEL__OTLP_ENDPOINT: this.require<OtlpReceiver>('kc.receiver').origin,
      OTEL__TRACES_SAMPLER: 'always_on',
      OTEL__RESOURCE_DETECTORS: '',
    },
  });
  assert.equal(stdout.trim().split('\n').at(-1), 'archinest');
});

Then('an HTTP client span with attribute {string} containing {string} should be exported', async function (this: ScenarioContext, attribute: string, expected: string) {
  const receiver = this.require<OtlpReceiver>('kc.receiver');
  await receiver.waitFor('/v1/traces');
  const spans = spansOf(receiver.json('/v1/traces'));
  const found = spans.filter((span) => span.kind === CLIENT_SPAN && String(spanAttribute(span, attribute)).includes(expected));
  assert.ok(found.length > 0, JSON.stringify(spans.map((span) => [span.name, span.attributes])));
});

Then('no exported span should contain the admin client secret', function (this: ScenarioContext) {
  assert.ok(!JSON.stringify(this.require<OtlpReceiver>('kc.receiver').json('/v1/traces')).includes('admin-secret'));
});
